import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
}));

vi.mock('electron', () => ({
  net: { fetch: mocks.fetch },
}));

import {
  AgentProviderError,
  isAgentProviderContextWindowExceeded,
  streamAgentProviderTurn,
} from './agent-provider-client';
import type { AgentProviderTurnInput } from './agent-provider-model';

const providerTurnInput = {
  maxOutputTokens: 512,
  messages: [{ content: '检查媒体', role: 'user' as const }],
  model: 'gpt-test',
  systemPrompt: 'system',
  tools: [],
};

const deepSeekProfile = { apiKey: 'test-key', baseUrl: 'https://api.deepseek.com', providerType: 'deepseek' as const };
const deepSeekThinkingInput: AgentProviderTurnInput = {
  ...providerTurnInput,
  deepseekThinking: true,
  model: 'deepseek-flash',
  reasoningEffort: 'low',
  tools: [{ description: 'List files', inputSchema: { type: 'object' }, name: 'file.list' }],
};

function deepSeekEvent(delta: object, finishReason: string | null = null): string {
  return `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finishReason }] })}\n\n`;
}

function splitUtf8Inside(text: string, target: string): Uint8Array[] {
  const bytes = new TextEncoder().encode(text);
  const targetBytes = new TextEncoder().encode(target);
  const targetStart = bytes.findIndex((value, index) => (
    value === targetBytes[0]
    && targetBytes.every((targetValue, offset) => bytes[index + offset] === targetValue)
  ));
  if (targetStart < 0 || targetBytes.length < 2) throw new Error('测试文本中缺少目标字符');
  const splitAt = targetStart + 1;
  return [bytes.slice(0, splitAt), bytes.slice(splitAt)];
}

describe('Agent provider client', () => {
  it.each(['net::ERR_CONNECTION_CLOSED', 'net::ERR_CONNECTION_RESET', 'net::ERR_NETWORK_CHANGED'])(
    'retries Electron transport failure %s without changing the request', async message => {
      const retry = vi.fn();
      const success = `data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] })}\n\n`;
      mocks.fetch.mockRejectedValueOnce(new Error(message)).mockResolvedValueOnce(new Response(success));
      await expect(streamAgentProviderTurn({ apiKey: '', baseUrl: 'https://example.com', providerType: 'openai' },
        providerTurnInput, vi.fn(), new AbortController().signal, undefined, { retryDelayMs: 0, onRetry: retry }))
        .resolves.toMatchObject({ content: 'ok' });
      expect(mocks.fetch).toHaveBeenCalledTimes(2);
      expect(mocks.fetch.mock.calls[0][1].body).toBe(mocks.fetch.mock.calls[1][1].body);
      expect(retry).toHaveBeenCalledWith(1, 5, 0);
    },
  );
  it('bounds transport retries and does not retry certificate or unknown errors', async () => {
    const profile = { apiKey: '', baseUrl: 'https://example.com', providerType: 'openai' as const };
    mocks.fetch.mockRejectedValue(new Error('net::ERR_CONNECTION_CLOSED'));
    await expect(streamAgentProviderTurn(profile, providerTurnInput, vi.fn(), new AbortController().signal,
      undefined, { retryDelayMs: 0 })).rejects.toThrow('net::ERR_CONNECTION_CLOSED');
    expect(mocks.fetch).toHaveBeenCalledTimes(6);
    for (const message of ['net::ERR_CERT_AUTHORITY_INVALID', 'unexpected parser failure']) {
      mocks.fetch.mockReset().mockRejectedValue(new Error(message));
      await expect(streamAgentProviderTurn(profile, providerTurnInput, vi.fn(), new AbortController().signal,
        undefined, { retryDelayMs: 0 })).rejects.toThrow(message);
      expect(mocks.fetch).toHaveBeenCalledOnce();
    }
  });
  it('never replays a transport failure after visible text', async () => {
    const delta = `data: ${JSON.stringify({ choices: [{ delta: { content: 'partial' } }] })}\n\n`;
    let chunks = 0;
    mocks.fetch.mockResolvedValue(new Response(new ReadableStream({ pull(controller) {
      if (chunks++ === 0) controller.enqueue(new TextEncoder().encode(delta));
      else controller.error(new Error('net::ERR_CONNECTION_CLOSED'));
    } })));
    const onDelta = vi.fn();
    await expect(streamAgentProviderTurn({ apiKey: '', baseUrl: 'https://example.com', providerType: 'openai' },
      providerTurnInput, onDelta, new AbortController().signal, undefined, { retryDelayMs: 0 }))
      .rejects.toThrow('net::ERR_CONNECTION_CLOSED');
    expect(onDelta).toHaveBeenCalledWith('partial');
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });
  beforeEach(() => {
    mocks.fetch.mockReset();
  });

  it.each(['deepseek-flash', 'deepseek-v4-pro'])('continues a %s tool call in non-thinking mode', async model => {
    const profile = { apiKey: 'test-key', baseUrl: 'https://api.deepseek.com', providerType: 'deepseek' as const };
    const input: AgentProviderTurnInput = {
      ...providerTurnInput,
      model,
      reasoningEffort: 'high',
      tools: [{ name: 'file.list', description: 'List files', inputSchema: { type: 'object' } }],
    };
    const event = (delta: object, finishReason: string) => new Response(
      `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finishReason }] })}\n\ndata: [DONE]\n\n`,
    );
    const makeCall = (turn: AgentProviderTurnInput) => streamAgentProviderTurn(profile, turn, vi.fn(), new AbortController().signal);
    mocks.fetch
      .mockResolvedValueOnce(event({
        tool_calls: [{ index: 0, id: 'deepseek-call', type: 'function', function: { name: 'file_list', arguments: '{}' } }],
      }, 'tool_calls'))
      .mockImplementationOnce((_url, options) => {
        const body = JSON.parse(options.body);
        if (body.thinking?.type !== 'disabled' && !body.messages[2].reasoning_content) {
          return new Response(JSON.stringify({ error: { message: 'Missing reasoning_content' } }), { status: 400 });
        }
        return event({ content: '读取完毕。' }, 'stop');
      });

    const first = await makeCall(input);
    expect(first.toolCalls).toEqual([{ id: 'deepseek-call', input: {}, name: 'file.list' }]);
    const next = await makeCall({ ...input, messages: [
      ...input.messages,
      { role: 'assistant', content: first.content, toolCalls: first.toolCalls },
      { role: 'tool', name: 'file.list', toolCallId: first.toolCalls[0].id, content: '{"ok":true}' },
    ] });
    expect(next.content).toBe('读取完毕。');
    for (const [url, options] of mocks.fetch.mock.calls) {
      expect(url).toBe('https://api.deepseek.com/chat/completions');
      const body = JSON.parse(options.body);
      expect(body).toMatchObject({ model, thinking: { type: 'disabled' }, max_tokens: 512 });
      expect(body).not.toHaveProperty('reasoning_effort');
    }
    expect(JSON.parse(mocks.fetch.mock.calls[1][1].body).messages.slice(2)).toMatchObject([
      { role: 'assistant', tool_calls: [{ id: 'deepseek-call' }] },
      { content: '{"ok":true}', role: 'tool', tool_call_id: 'deepseek-call' },
    ]);
  });

  it.each(['deepseek-flash', 'deepseek-v4-pro'])('retains %s thinking privately on tool continuations and a follow-up message', async model => {
    const input = { ...deepSeekThinkingInput, model };
    const onDelta = vi.fn();
    const makeCall = (turn: AgentProviderTurnInput) => streamAgentProviderTurn(
      deepSeekProfile, turn, onDelta, new AbortController().signal,
    );
    mocks.fetch
      .mockResolvedValueOnce(new Response(
        deepSeekEvent({ reasoning_content: ' 第一块\n', content: null })
        + deepSeekEvent({ reasoning_content: '第二块 \t', tool_calls: [{
          id: 'call-1', index: 0, type: 'function', function: { name: 'file_list', arguments: '{}' },
        }] }, 'tool_calls')
        + 'data: [DONE]\n\n',
      ))
      .mockResolvedValueOnce(new Response(
        deepSeekEvent({ reasoning_content: '第三块 ', content: '工具已完成。' }, 'stop') + 'data: [DONE]\n\n',
      ))
      .mockResolvedValueOnce(new Response(
        deepSeekEvent({ reasoning_content: null })
        + deepSeekEvent({ reasoning_content: '新一轮', content: '收到。' }, 'stop') + 'data: [DONE]\n\n',
      ));

    const first = await makeCall(input);
    expect(first).toMatchObject({
      content: '', reasoningContent: ' 第一块\n第二块 \t',
      toolCalls: [{ id: 'call-1', input: {}, name: 'file.list' }],
    });
    expect(onDelta).not.toHaveBeenCalled();
    const next = { ...input, messages: [
      ...input.messages,
      { role: 'assistant' as const, content: first.content, reasoningContent: first.reasoningContent, toolCalls: first.toolCalls },
      { role: 'tool' as const, content: '{"ok":true}', toolCallId: 'call-1', name: 'file.list' },
    ] };
    const second = await makeCall(next);
    expect(second).toMatchObject({ content: '工具已完成。', reasoningContent: '第三块 ' });
    await expect(makeCall({ ...next, messages: [
      ...next.messages,
      { role: 'assistant', content: second.content, reasoningContent: second.reasoningContent },
      { role: 'user', content: '继续' },
    ] })).resolves.toMatchObject({ content: '收到。', reasoningContent: '新一轮' });
    expect(onDelta.mock.calls).toEqual([['工具已完成。'], ['收到。']]);
    expect(mocks.fetch.mock.calls[1][1]).toMatchObject({ method: 'POST', redirect: 'error' });
    const last = JSON.parse(mocks.fetch.mock.calls[2][1].body);
    expect(last).toMatchObject({ model, thinking: { type: 'enabled' }, reasoning_effort: 'low' });
    expect(last.messages.slice(2)).toMatchObject([
      { role: 'assistant', reasoning_content: first.reasoningContent, tool_calls: [{ id: 'call-1' }] },
      { role: 'tool', tool_call_id: 'call-1' },
      { role: 'assistant', reasoning_content: second.reasoningContent },
      { role: 'user', content: '继续' },
    ]);
  });

  it.each([
    { profile: deepSeekProfile, enabled: false },
    { profile: { ...deepSeekProfile, baseUrl: 'https://proxy.example/api' }, enabled: true },
    { profile: { ...deepSeekProfile, providerType: 'openai' as const }, enabled: true },
  ])('drops unsolicited private reasoning on inactive or non-official paths', async ({ profile, enabled }) => {
    mocks.fetch.mockResolvedValueOnce(new Response(
      deepSeekEvent({ reasoning_content: 'private', content: 'visible' }, 'stop') + 'data: [DONE]\n\n',
    ));
    const onDelta = vi.fn();
    const result = await streamAgentProviderTurn(
      profile, { ...deepSeekThinkingInput, deepseekThinking: enabled }, onDelta, new AbortController().signal,
    );
    expect(result).toEqual({ content: 'visible', toolCalls: [] });
    expect(onDelta.mock.calls).toEqual([['visible']]);
  });

  it('rejects a thought-mode tool call lacking a replayable reasoning string', async () => {
    mocks.fetch.mockResolvedValueOnce(new Response(
      deepSeekEvent({ reasoning_content: { malformed: true }, tool_calls: [{
        id: 'call-1', index: 0, function: { name: 'file_list', arguments: '{}' },
      }] }, 'tool_calls') + 'data: [DONE]\n\n',
    ));
    await expect(streamAgentProviderTurn(
      deepSeekProfile, deepSeekThinkingInput, vi.fn(), new AbortController().signal,
    )).rejects.toMatchObject({ code: 'reasoning_history_required' });
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });

  it('bounds private reasoning across events without emitting or executing the partial response', async () => {
    const cancel = vi.fn();
    mocks.fetch.mockResolvedValueOnce(new Response(new ReadableStream({
      cancel,
      start(controller) {
        controller.enqueue(new TextEncoder().encode(
          deepSeekEvent({ reasoning_content: ' 12' }) + deepSeekEvent({ reasoning_content: '34 ' }),
        ));
      },
    })));
    const onDelta = vi.fn();
    await expect(streamAgentProviderTurn(deepSeekProfile, deepSeekThinkingInput, onDelta,
      new AbortController().signal, { maxReasoningContentCharacters: 5 },
    )).rejects.toThrow('DeepSeek 单轮思考内容超过安全上限');
    expect(onDelta).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });

  it('discards unfinished private reasoning from an interrupted stream before retry', async () => {
    mocks.fetch
      .mockResolvedValueOnce(new Response(deepSeekEvent({
        reasoning_content: 'discarded despite a premature finish',
      }, 'stop')))
      .mockResolvedValueOnce(new Response(
        deepSeekEvent({ reasoning_content: 'kept ', content: 'ok' }, 'stop') + 'data: [DONE]\n\n',
      ));
    const onDelta = vi.fn();
    await expect(streamAgentProviderTurn(deepSeekProfile, deepSeekThinkingInput, onDelta,
      new AbortController().signal, undefined, { retryDelayMs: 0 },
    )).resolves.toEqual({ content: 'ok', reasoningContent: 'kept ', toolCalls: [] });
    expect(onDelta.mock.calls).toEqual([['ok']]);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.fetch.mock.calls[0][1].body).toEqual(mocks.fetch.mock.calls[1][1].body);
  });

  it('returns a bounded diagnostic when an upstream protocol error echoes private request data', async () => {
    mocks.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
      error: { message: 'reasoning_content must be present; private response is echoed here' },
    }), { status: 400 }));
    await expect(streamAgentProviderTurn(deepSeekProfile, deepSeekThinkingInput, vi.fn(),
      new AbortController().signal,
    )).rejects.toMatchObject({
      code: 'reasoning_history_required', message: 'DeepSeek 请求缺少工具续接所需的思考内容（HTTP 400）', status: 400,
    });
  });

  it('keeps buffered candidate deltas private and retries discarded partial content', async () => {
    const event = (text: string, finish?: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: finish }] })}\n\n`;
    let chunks = 0;
    mocks.fetch.mockResolvedValueOnce(new Response(new ReadableStream({ pull(controller) {
      if (chunks++ === 0) controller.enqueue(new TextEncoder().encode(event('wrong candidate')));
      else controller.error(new Error('net::ERR_CONNECTION_CLOSED'));
    } }))).mockResolvedValueOnce(new Response(event('checked answer', 'stop')));
    const onDelta = vi.fn();
    const output = await streamAgentProviderTurn({ apiKey: '', baseUrl: 'https://example.com', providerType: 'openai' },
      providerTurnInput, onDelta, new AbortController().signal, undefined, { bufferOutput: true, retryDelayMs: 0 });
    expect(output.content).toBe('checked answer');
    expect(onDelta).not.toHaveBeenCalled();
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it('preserves a bounded Retry-After value on HTTP errors', async () => {
    mocks.fetch.mockResolvedValueOnce(new Response('busy', { status: 429, headers: { 'Retry-After': '25' } }));
    await expect(streamAgentProviderTurn({ apiKey: '', baseUrl: 'https://example.com', providerType: 'openai' },
      providerTurnInput, vi.fn(), new AbortController().signal, undefined, { maxRetries: 0 }))
      .rejects.toMatchObject({ retryAfterMs: 25000, status: 429 });
  });

  it('preserves Chinese text when UTF-8 code points cross response chunks', async () => {
    const event = `data: ${JSON.stringify({
      choices: [{ delta: { content: '编码档次：LC' } }],
    })}\n\ndata: ${JSON.stringify({
      choices: [{ delta: {}, finish_reason: 'stop' }],
      usage: { completion_tokens: 8, prompt_tokens: 32, total_tokens: 40 },
    })}\n\n`;
    const chunks = splitUtf8Inside(event, '档');
    mocks.fetch.mockResolvedValueOnce(new Response(new ReadableStream({
      start(controller) {
        chunks.forEach(chunk => controller.enqueue(chunk));
        controller.close();
      },
    }), {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      status: 200,
    }));
    const deltas: string[] = [];

    const result = await streamAgentProviderTurn({
      apiKey: 'secret',
      baseUrl: 'https://api.example/v1',
      providerType: 'openai',
    }, {
      maxOutputTokens: 768,
      messages: [{ content: '检查媒体', role: 'user' }],
      model: 'gpt-test',
      systemPrompt: 'system',
      tools: [],
    }, delta => deltas.push(delta), new AbortController().signal);

    expect(deltas.join('')).toBe('编码档次：LC');
    expect(result.content).toBe('编码档次：LC');
    expect(result.usage).toEqual({
      inputTokens: 32,
      outputTokens: 8,
      totalTokens: 40,
    });
    expect(JSON.parse(String(mocks.fetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      max_completion_tokens: 768,
      stream_options: { include_usage: true },
    });
  });

  it.each([undefined, 'length', 'content_filter'])('rejects incomplete or abnormal completion: %s', async reason => {
    const event = `data: ${JSON.stringify({ choices: [{ delta: { content: 'partial answer' }, finish_reason: reason }] })}\n\n`;
    mocks.fetch.mockResolvedValueOnce(new Response(event, { status: 200 }));
    await expect(streamAgentProviderTurn({ apiKey: '', baseUrl: 'https://example.com', providerType: 'openai' },
      providerTurnInput, vi.fn(), new AbortController().signal, undefined, { retryDelayMs: 0 }))
      .rejects.toBeInstanceOf(AgentProviderError);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it('requires Claude message_stop and rejects token-limited Claude completion', async () => {
    const stream = (reason: string, completed: boolean) => [
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'answer' } },
      { type: 'message_delta', delta: { stop_reason: reason } },
      ...(completed ? [{ type: 'message_stop' }] : []),
    ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('');
    const profile = { apiKey: '', baseUrl: 'https://example.com', providerType: 'claude' as const };
    mocks.fetch.mockResolvedValueOnce(new Response(stream('end_turn', true)));
    await expect(streamAgentProviderTurn(profile, providerTurnInput, vi.fn(), new AbortController().signal)).resolves.toMatchObject({ content: 'answer' });
    for (const [reason, completed] of [['end_turn', false], ['max_tokens', true]] as const) {
      mocks.fetch.mockResolvedValueOnce(new Response(stream(reason, completed)));
      await expect(streamAgentProviderTurn(profile, providerTurnInput, vi.fn(), new AbortController().signal)).rejects.toBeInstanceOf(AgentProviderError);
    }
  });

  it('retries transient HTTP errors before text but never replays displayed text', async () => {
    const profile = { apiKey: '', baseUrl: 'https://example.com', providerType: 'openai' as const };
    const success = `data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] })}\n\n`;
    mocks.fetch.mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(new Response(success));
    await expect(streamAgentProviderTurn(profile, providerTurnInput, vi.fn(), new AbortController().signal, undefined, { retryDelayMs: 0 }))
      .resolves.toMatchObject({ content: 'ok' });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it('bounds idle waits and permits cancellation during retry backoff', async () => {
    const profile = { apiKey: '', baseUrl: 'https://example.com', providerType: 'openai' as const };
    mocks.fetch.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    await expect(streamAgentProviderTurn(profile, providerTurnInput, vi.fn(), new AbortController().signal, undefined, { idleTimeoutMs: 10, maxRetries: 0 }))
      .rejects.toMatchObject({ code: 'request_timeout' });
    const controller = new AbortController();
    mocks.fetch.mockResolvedValueOnce(new Response('busy', { status: 503 }));
    const pending = streamAgentProviderTurn(profile, providerTurnInput, vi.fn(), controller.signal, undefined, { retryDelayMs: 1_000 });
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise(resolve => setTimeout(resolve, 10));
    controller.abort();
    await assertion;
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it('cancels a stream whose pending SSE event exceeds the configured limit', async () => {
    const cancel = vi.fn();
    mocks.fetch.mockResolvedValueOnce(new Response(new ReadableStream({
      cancel,
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(64)));
      },
    }), {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      status: 200,
    }));

    await expect(streamAgentProviderTurn({
      apiKey: 'secret',
      baseUrl: 'https://api.example/v1',
      providerType: 'openai',
    }, {
      maxOutputTokens: 512,
      messages: [{ content: '检查媒体', role: 'user' }],
      model: 'gpt-test',
      systemPrompt: 'system',
      tools: [],
    }, vi.fn(), new AbortController().signal, {
      maxEventBufferCharacters: 32,
    })).rejects.toThrow('Agent Provider 流式事件超过安全上限');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('preserves a structured OpenAI context-window error from an HTTP response', async () => {
    mocks.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
      error: {
        code: 'context_length_exceeded',
        message: 'Your input exceeds the context window of this model.',
        type: 'invalid_request_error',
      },
    }), {
      headers: { 'Content-Type': 'application/json' },
      status: 400,
    }));

    const error = await streamAgentProviderTurn({
      apiKey: 'secret',
      baseUrl: 'https://api.example/v1',
      providerType: 'openai',
    }, providerTurnInput, vi.fn(), new AbortController().signal).catch(value => value);

    expect(error).toBeInstanceOf(AgentProviderError);
    expect(error).toMatchObject({
      code: 'context_length_exceeded',
      kind: 'context_window_exceeded',
      message: 'Your input exceeds the context window of this model.',
      status: 400,
      type: 'invalid_request_error',
    });
    expect(isAgentProviderContextWindowExceeded(error)).toBe(true);
  });

  it('preserves and classifies an OpenAI context-window error from an SSE event', async () => {
    const event = `data: ${JSON.stringify({
      error: {
        code: 'context_length_exceeded',
        message: 'Maximum context length exceeded.',
        type: 'invalid_request_error',
      },
    })}\n\n`;
    mocks.fetch.mockResolvedValueOnce(new Response(event, {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      status: 200,
    }));

    const error = await streamAgentProviderTurn({
      apiKey: 'secret',
      baseUrl: 'https://api.example/v1',
      providerType: 'deepseek',
    }, providerTurnInput, vi.fn(), new AbortController().signal).catch(value => value);

    expect(error).toMatchObject({
      code: 'context_length_exceeded',
      kind: 'context_window_exceeded',
      status: 200,
      type: 'invalid_request_error',
    });
    expect(isAgentProviderContextWindowExceeded(error)).toBe(true);
  });

  it('classifies Claude prompt-too-long errors only for invalid_request_error', async () => {
    const event = `data: ${JSON.stringify({
      error: {
        message: 'prompt is too long: 210000 tokens > 200000 maximum',
        type: 'invalid_request_error',
      },
      type: 'error',
    })}\n\n`;
    mocks.fetch.mockResolvedValueOnce(new Response(event, {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      status: 200,
    }));

    const error = await streamAgentProviderTurn({
      apiKey: 'secret',
      baseUrl: 'https://api.anthropic.com/v1',
      providerType: 'claude',
    }, providerTurnInput, vi.fn(), new AbortController().signal).catch(value => value);

    expect(error).toMatchObject({
      kind: 'context_window_exceeded',
      message: 'prompt is too long: 210000 tokens > 200000 maximum',
      status: 200,
      type: 'invalid_request_error',
    });
    expect(isAgentProviderContextWindowExceeded(error)).toBe(true);
  });

  it('does not misclassify authentication or ordinary Claude validation errors', async () => {
    mocks.fetch
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: {
          code: 'invalid_api_key',
          message: 'Incorrect API key provided.',
          type: 'invalid_request_error',
        },
      }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: {
          message: 'temperature must be between 0 and 1',
          type: 'invalid_request_error',
        },
        type: 'error',
      }), { status: 400 }));

    const authenticationError = await streamAgentProviderTurn({
      apiKey: 'bad-secret',
      baseUrl: 'https://api.example/v1',
      providerType: 'openai',
    }, providerTurnInput, vi.fn(), new AbortController().signal).catch(value => value);
    const validationError = await streamAgentProviderTurn({
      apiKey: 'secret',
      baseUrl: 'https://api.anthropic.com/v1',
      providerType: 'claude',
    }, providerTurnInput, vi.fn(), new AbortController().signal).catch(value => value);

    expect(authenticationError).toMatchObject({
      code: 'invalid_api_key',
      kind: 'provider_error',
      status: 401,
      type: 'invalid_request_error',
    });
    expect(validationError).toMatchObject({
      kind: 'provider_error',
      status: 400,
      type: 'invalid_request_error',
    });
    expect(isAgentProviderContextWindowExceeded(authenticationError)).toBe(false);
    expect(isAgentProviderContextWindowExceeded(validationError)).toBe(false);
  });
});
