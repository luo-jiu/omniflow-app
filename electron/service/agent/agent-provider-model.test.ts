import { describe, expect, it } from 'vitest';

import type { AgentTool } from './agent-tool-registry';
import { agentPlanControlTool } from './agent-plan-model';
import {
  buildAgentProviderRequestBody,
  consumeAgentProviderStreamEvent,
  createAgentProviderStreamState,
  finalizeAgentProviderToolCalls,
  type AgentProviderTurnInput,
} from './agent-provider-model';

const fileListTool: AgentTool = {
  description: 'List files',
  execute: async () => ({ ok: true }),
  inputSchema: {
    properties: { directoryId: { type: 'integer' } },
    type: 'object',
  },
  name: 'file.list',
  risk: 'read',
};

const fileStatTool: AgentTool = {
  ...fileListTool,
  description: 'Read file metadata',
  name: 'file.stat',
};

describe('agent provider model', () => {
  it.each([
    { baseUrl: 'https://api.deepseek.com/v1/', model: 'deepseek-flash', hasTools: true, disabled: true },
    { baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro', hasTools: false, disabled: false },
    { baseUrl: 'https://example.invalid', model: 'deepseek-flash', hasTools: true, disabled: false },
    { baseUrl: 'https://api.deepseek.com.example.invalid', model: 'deepseek-flash', hasTools: true, disabled: false },
    { baseUrl: 'https://api.deepseek.com', model: 'custom-model', hasTools: true, disabled: false },
  ])('scopes DeepSeek tool compatibility to $baseUrl $model tools=$hasTools', ({ baseUrl, model, hasTools, disabled }) => {
    const body = buildAgentProviderRequestBody({ apiKey: 'test-key', baseUrl, providerType: 'deepseek' }, {
      maxOutputTokens: 512,
      messages: [{ role: 'user', content: '检查媒体' }],
      model,
      reasoningEffort: 'high',
      systemPrompt: 'system',
      tools: hasTools ? [fileListTool] : [],
    });
    if (disabled) {
      expect(body).toMatchObject({ thinking: { type: 'disabled' } });
      expect(body).not.toHaveProperty('reasoning_effort');
    } else {
      expect(body).not.toHaveProperty('thinking');
      expect(body.reasoning_effort).toBe('high');
    }
  });

  it.each([
    { providerType: 'deepseek', baseUrl: 'https://api.deepseek.com/v1/', model: 'deepseek-flash', enabled: true },
    { providerType: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro', enabled: true },
    { providerType: 'deepseek', baseUrl: 'https://api.deepseek.com.example.invalid', model: 'deepseek-flash', enabled: false },
    { providerType: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'custom', enabled: false },
    { providerType: 'openai', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro', enabled: false },
    { providerType: 'claude', baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro', enabled: false },
  ] as const)('limits thinking continuations to $providerType $baseUrl $model', ({ providerType, baseUrl, model, enabled }) => {
    const connection = { apiKey: 'test-key', baseUrl, providerType };
    const input: AgentProviderTurnInput = {
      deepseekThinking: true,
      maxOutputTokens: 512,
      messages: [
        { role: 'user', content: '检查媒体' },
        { role: 'assistant', content: '公开文本', reasoningContent: ' 第一轮\n' },
        { role: 'user', content: '继续' },
        {
          role: 'assistant',
          content: '',
          reasoningContent: '第二轮 \t',
          toolCalls: [{ id: 'call-1', name: 'file.list', input: {} }],
        },
        { role: 'tool', content: '{"ok":true}', name: 'file.list', toolCallId: 'call-1' },
      ],
      model,
      systemPrompt: 'system',
      tools: [fileListTool],
    };

    const request = buildAgentProviderRequestBody(connection, input);
    if (enabled) {
      expect(request.thinking).toEqual({ type: 'enabled' });
      expect((request.messages as unknown[]).slice(2)).toEqual([
        { role: 'assistant', content: '公开文本', reasoning_content: ' 第一轮\n' },
        { role: 'user', content: '继续' },
        {
          role: 'assistant', content: null, reasoning_content: '第二轮 \t',
          tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'file_list', arguments: '{}' } }],
        },
        { role: 'tool', content: '{"ok":true}', tool_call_id: 'call-1' },
      ]);
    } else {
      expect(request).not.toHaveProperty('thinking');
      expect(JSON.stringify(request)).not.toContain('reasoning_content');
    }
    const withoutTools = buildAgentProviderRequestBody(connection, { ...input, tools: [] });
    expect(JSON.stringify(withoutTools)).not.toContain('reasoning_content');
  });

  it.each(['auto', 'low', 'medium', 'high', 'xhigh', 'max'] as const)(
    'maps DeepSeek thinking effort %s to its accepted request field',
    (effort) => {
      const request = buildAgentProviderRequestBody({
        apiKey: 'test-key', baseUrl: 'https://api.deepseek.com', providerType: 'deepseek',
      }, {
        deepseekThinking: true,
        maxOutputTokens: 512,
        messages: [{ role: 'user', content: '检查媒体' }],
        model: 'deepseek-flash',
        reasoningEffort: effort,
        systemPrompt: 'system',
        tools: [fileListTool],
      });
      expect(request.thinking).toEqual({ type: 'enabled' });
      expect(request.reasoning_effort).toBe(['low', 'high', 'max'].includes(effort) ? effort : undefined);
    },
  );

  it('builds OpenAI-compatible tool messages and schemas', () => {
    const body = buildAgentProviderRequestBody({
      apiKey: 'secret',
      baseUrl: 'https://api.openai.com/v1',
      providerType: 'openai',
    }, {
      maxOutputTokens: 2_048,
      messages: [
        { content: '查看当前目录', role: 'user' },
        {
          content: '',
          role: 'assistant',
          toolCalls: [{ id: 'call-1', input: { directoryId: 3 }, name: 'file.list' }],
        },
        { content: '{"ok":true}', name: 'file.list', role: 'tool', toolCallId: 'call-1' },
      ],
      model: 'gpt-5-mini',
      reasoningEffort: 'high',
      systemPrompt: 'system',
      tools: [fileListTool],
    });

    expect(body).toMatchObject({
      max_completion_tokens: 2_048,
      messages: [
        { content: 'system', role: 'system' },
        { content: '查看当前目录', role: 'user' },
        {
          role: 'assistant',
          tool_calls: [{
            function: { arguments: '{"directoryId":3}', name: 'file_list' },
            id: 'call-1',
            type: 'function',
          }],
        },
        { content: '{"ok":true}', role: 'tool', tool_call_id: 'call-1' },
      ],
      stream: true,
      stream_options: { include_usage: true },
      reasoning_effort: 'high',
      tools: [{ function: { name: 'file_list' }, type: 'function' }],
    });
    expect(body).not.toHaveProperty('max_tokens');
  });

  it('groups Claude tool results into the next user message', () => {
    const body = buildAgentProviderRequestBody({
      apiKey: 'secret',
      baseUrl: 'https://api.anthropic.com/v1',
      providerType: 'claude',
    }, {
      maxOutputTokens: 3_072,
      messages: [
        { content: '查看文件', role: 'user' },
        {
          content: '我来查看。',
          role: 'assistant',
          toolCalls: [
            { id: 'call-1', input: {}, name: 'file.list' },
            { id: 'call-2', input: { nodeId: 8 }, name: 'file.stat' },
          ],
        },
        { content: '{"ok":true}', name: 'file.list', role: 'tool', toolCallId: 'call-1' },
        { content: '{"ok":true}', name: 'file.stat', role: 'tool', toolCallId: 'call-2' },
      ],
      model: 'claude-sonnet-4-6',
      reasoningEffort: 'medium',
      systemPrompt: 'system',
      tools: [fileListTool, fileStatTool],
    });
    const messages = body.messages as Array<Record<string, any>>;

    expect(messages).toHaveLength(3);
    expect(messages[1].content).toEqual([
      { text: '我来查看。', type: 'text' },
      { id: 'call-1', input: {}, name: 'file_list', type: 'tool_use' },
      { id: 'call-2', input: { nodeId: 8 }, name: 'file_stat', type: 'tool_use' },
    ]);
    expect(messages[2].content).toHaveLength(2);
    expect(body.tools).toEqual([
      {
        description: 'List files',
        input_schema: fileListTool.inputSchema,
        name: 'file_list',
      },
      {
        description: 'Read file metadata',
        input_schema: fileStatTool.inputSchema,
        name: 'file_stat',
      },
    ]);
    expect(body.output_config).toEqual({ effort: 'medium' });
    expect(body.max_tokens).toBe(3_072);
    expect(body).not.toHaveProperty('max_completion_tokens');
  });

  it.each(['deepseek', 'local'] as const)(
    'uses the compatible max_tokens field for %s Agent requests',
    (providerType) => {
      const body = buildAgentProviderRequestBody({
        apiKey: 'secret',
        baseUrl: 'https://api.example/v1',
        providerType,
      }, {
        maxOutputTokens: 1_536,
        messages: [{ content: '查看当前目录', role: 'user' }],
        model: 'test-model',
        systemPrompt: 'system',
        tools: [fileListTool],
      });

      expect(body.max_tokens).toBe(1_536);
      expect(body).not.toHaveProperty('max_completion_tokens');
      if (providerType === 'deepseek') {
        expect(body.stream_options).toEqual({ include_usage: true });
      } else {
        expect(body).not.toHaveProperty('stream_options');
      }
    },
  );

  it('carries provider-only control calls without requiring a business Tool', () => {
    const messages = [
      {
        content: '',
        role: 'assistant' as const,
        toolCalls: [{
          id: 'call-plan',
          input: {
            steps: [
              { title: '读取目录', toolName: 'file.list' },
              { title: '检查文件', toolName: 'file.stat' },
            ],
          },
          name: 'agent.plan.set',
        }],
      },
      {
        content: '{"ok":true}',
        name: 'agent.plan.set',
        role: 'tool' as const,
        toolCallId: 'call-plan',
      },
    ];
    const openAI = buildAgentProviderRequestBody({
      apiKey: 'secret',
      baseUrl: 'https://api.openai.com/v1',
      providerType: 'openai',
    }, {
      maxOutputTokens: 1_024,
      messages,
      model: 'gpt-5-mini',
      systemPrompt: 'system',
      tools: [agentPlanControlTool],
    });
    const claude = buildAgentProviderRequestBody({
      apiKey: 'secret',
      baseUrl: 'https://api.anthropic.com/v1',
      providerType: 'claude',
    }, {
      maxOutputTokens: 1_024,
      messages,
      model: 'claude-sonnet-4-5',
      systemPrompt: 'system',
      tools: [agentPlanControlTool],
    });

    expect((openAI.tools as Array<Record<string, any>>)[0]).toMatchObject({
      function: { name: 'agent_plan_set' },
      type: 'function',
    });
    expect((openAI.messages as Array<Record<string, any>>).slice(-2)).toEqual([
      expect.objectContaining({
        tool_calls: [expect.objectContaining({
          function: expect.objectContaining({ name: 'agent_plan_set' }),
          id: 'call-plan',
        })],
      }),
      { content: '{"ok":true}', role: 'tool', tool_call_id: 'call-plan' },
    ]);
    expect((claude.tools as Array<Record<string, any>>)[0]).toMatchObject({
      name: 'agent_plan_set',
    });
    expect((claude.messages as Array<Record<string, any>>).slice(-2)).toEqual([
      expect.objectContaining({
        content: [expect.objectContaining({ id: 'call-plan', name: 'agent_plan_set' })],
        role: 'assistant',
      }),
      {
        content: [{ content: '{"ok":true}', tool_use_id: 'call-plan', type: 'tool_result' }],
        role: 'user',
      },
    ]);
  });

  it('assembles OpenAI tool argument fragments and text deltas', () => {
    const state = createAgentProviderStreamState();
    expect(consumeAgentProviderStreamEvent('deepseek', {
      choices: [{ delta: { content: '先查看。' } }],
    }, state)).toBe('先查看。');
    consumeAgentProviderStreamEvent('deepseek', {
      choices: [{ delta: { tool_calls: [{
        function: { arguments: '{"node', name: 'file_stat' },
        id: 'call-1',
        index: 0,
      }] } }],
    }, state);
    consumeAgentProviderStreamEvent('deepseek', {
      choices: [{ delta: { tool_calls: [{
        function: { arguments: 'Id":8}' },
        index: 0,
      }] } }],
    }, state);

    expect(state.content).toBe('先查看。');
    expect(finalizeAgentProviderToolCalls(state, [fileListTool, fileStatTool])).toEqual([
      { id: 'call-1', input: { nodeId: 8 }, name: 'file.stat' },
    ]);
  });

  it('does not reject a valid provider turn only because it contains more than 16 Tool calls', () => {
    const state = createAgentProviderStreamState();
    Array.from({ length: 24 }, (_, index) => index).forEach((index) => {
      consumeAgentProviderStreamEvent('openai', {
        choices: [{ delta: { tool_calls: [{
          function: { arguments: '{}', name: 'file_list' },
          id: `call-${index}`,
          index,
        }] } }],
      }, state);
    });

    expect(finalizeAgentProviderToolCalls(state, [fileListTool])).toHaveLength(24);
  });

  it('assembles Claude tool_use input fragments', () => {
    const state = createAgentProviderStreamState();
    consumeAgentProviderStreamEvent('claude', {
      content_block: { id: 'toolu-1', input: {}, name: 'file_list', type: 'tool_use' },
      index: 1,
      type: 'content_block_start',
    }, state);
    consumeAgentProviderStreamEvent('claude', {
      delta: { partial_json: '{"directoryId":3}', type: 'input_json_delta' },
      index: 1,
      type: 'content_block_delta',
    }, state);

    expect(finalizeAgentProviderToolCalls(state, [fileListTool, fileStatTool])).toEqual([
      { id: 'toolu-1', input: { directoryId: 3 }, name: 'file.list' },
    ]);
  });

  it('captures OpenAI-compatible usage-only chunks without requiring a delta', () => {
    const state = createAgentProviderStreamState();

    expect(consumeAgentProviderStreamEvent('openai', {
      choices: [],
      usage: {
        completion_tokens: 23,
        completion_tokens_details: { reasoning_tokens: 7 },
        prompt_tokens: 101,
        prompt_tokens_details: { cached_tokens: 40 },
        total_tokens: 124,
      },
    }, state)).toBe('');
    expect(state.usage).toEqual({
      cachedInputTokens: 40,
      inputTokens: 101,
      outputTokens: 23,
      reasoningOutputTokens: 7,
      totalTokens: 124,
    });
  });

  it('does not turn absent or null usage fields into measured zero tokens', () => {
    const state = createAgentProviderStreamState();
    consumeAgentProviderStreamEvent('openai', { usage: { prompt_tokens: null, completion_tokens: 7 }, choices: [] }, state);
    expect(state.usage).toEqual({ outputTokens: 7 });
    expect(state.usage).not.toHaveProperty('inputTokens');
    const claude = createAgentProviderStreamState();
    consumeAgentProviderStreamEvent('claude', { type: 'message_delta', usage: { output_tokens: 9 } }, claude);
    expect(claude.usage).toEqual({ outputTokens: 9 });
  });

  it('merges Claude input/cache usage from message_start with final output usage', () => {
    const state = createAgentProviderStreamState();
    consumeAgentProviderStreamEvent('claude', {
      message: {
        usage: {
          cache_creation_input_tokens: 30,
          cache_read_input_tokens: 20,
          input_tokens: 100,
          output_tokens: 1,
        },
      },
      type: 'message_start',
    }, state);
    consumeAgentProviderStreamEvent('claude', {
      type: 'message_delta',
      usage: { output_tokens: 25 },
    }, state);

    expect(state.usage).toEqual({
      cachedInputTokens: 50,
      inputTokens: 150,
      outputTokens: 25,
      totalTokens: 175,
    });
  });

  it('rejects assistant content before an oversized delta is accumulated', () => {
    const state = createAgentProviderStreamState({ maxAssistantContentCharacters: 5 });
    expect(consumeAgentProviderStreamEvent('openai', {
      choices: [{ delta: { content: '12345' } }],
    }, state)).toBe('12345');

    expect(() => consumeAgentProviderStreamEvent('openai', {
      choices: [{ delta: { content: '6'.repeat(100) } }],
    }, state)).toThrow('Agent 回答超过安全上限');
    expect(state.content).toBe('12345');
  });

  it('rejects Tool argument fragments before either per-call or total limits are exceeded', () => {
    const perCallState = createAgentProviderStreamState({
      maxToolArgumentCharacters: 5,
      maxToolArgumentTotalCharacters: 10,
    });
    consumeAgentProviderStreamEvent('openai', {
      choices: [{ delta: { tool_calls: [{
        function: { arguments: '12345', name: 'file_stat' },
        id: 'call-1',
        index: 0,
      }] } }],
    }, perCallState);
    expect(() => consumeAgentProviderStreamEvent('openai', {
      choices: [{ delta: { tool_calls: [{
        function: { arguments: '6'.repeat(100) },
        index: 0,
      }] } }],
    }, perCallState)).toThrow('Agent Tool 参数超过安全上限');

    const totalState = createAgentProviderStreamState({
      maxToolArgumentCharacters: 10,
      maxToolArgumentTotalCharacters: 6,
    });
    consumeAgentProviderStreamEvent('openai', {
      choices: [{ delta: { tool_calls: [{
        function: { arguments: '123', name: 'file_list' },
        id: 'call-1',
        index: 0,
      }] } }],
    }, totalState);
    expect(() => consumeAgentProviderStreamEvent('openai', {
      choices: [{ delta: { tool_calls: [{
        function: { arguments: '4567' },
        id: 'call-2',
        index: 1,
      }] } }],
    }, totalState)).toThrow('Agent Tool 参数总量超过安全上限');
  });

  it('keeps bounded unknown Tool calls representable in provider history', () => {
    const body = buildAgentProviderRequestBody({
      apiKey: 'secret',
      baseUrl: 'https://api.openai.com/v1',
      providerType: 'openai',
    }, {
      maxOutputTokens: 1_024,
      messages: [
        {
          content: '',
          role: 'assistant',
          toolCalls: [{ id: 'unknown-call', input: { safe: true }, name: 'unknown.tool' }],
        },
        {
          content: '{"message":"Tool 不存在","ok":false}',
          name: 'unknown.tool',
          role: 'tool',
          toolCallId: 'unknown-call',
        },
      ],
      model: 'gpt-test',
      systemPrompt: 'system',
      tools: [fileListTool],
    });

    expect((body.messages as Array<Record<string, any>>)[1].tool_calls[0].function.name)
      .toBe('unknown_tool');
  });

  it('only emits provider-compatible names in schemas and assistant history', () => {
    const body = buildAgentProviderRequestBody({
      apiKey: 'secret',
      baseUrl: 'https://api.openai.com/v1',
      providerType: 'openai',
    }, {
      maxOutputTokens: 1_024,
      messages: [{
        content: '',
        role: 'assistant',
        toolCalls: [
          { id: 'call-1', input: {}, name: 'file.list' },
          { id: 'call-2', input: {}, name: 'file.stat' },
        ],
      }],
      model: 'gpt-5-mini',
      systemPrompt: 'system',
      tools: [fileListTool, fileStatTool],
    });
    const schemaNames = (body.tools as Array<Record<string, any>>)
      .map(tool => tool.function.name as string);
    const historyNames = ((body.messages as Array<Record<string, any>>)[1].tool_calls as Array<Record<string, any>>)
      .map(call => call.function.name as string);

    [...schemaNames, ...historyNames].forEach((name) => {
      expect(name).toMatch(/^[a-zA-Z0-9_-]+$/);
      expect(name.length).toBeLessThanOrEqual(64);
    });
  });

  it('rejects provider-name collisions after sanitizing or truncating tool names', () => {
    const collidingTool = (name: string): AgentTool => ({ ...fileListTool, name });
    const input = (tools: AgentTool[]) => ({
      maxOutputTokens: 1_024,
      messages: [],
      model: 'gpt-5-mini',
      systemPrompt: 'system',
      tools,
    });
    const connection = {
      apiKey: 'secret',
      baseUrl: 'https://api.openai.com/v1',
      providerType: 'openai' as const,
    };

    expect(() => buildAgentProviderRequestBody(
      connection,
      input([collidingTool('file.list'), collidingTool('file_list')]),
    )).toThrow('Agent Tool 名称在 Provider 协议中发生冲突');
    expect(() => buildAgentProviderRequestBody(connection, input([
      collidingTool(`${'a'.repeat(64)}.first`),
      collidingTool(`${'a'.repeat(64)}.second`),
    ]))).toThrow('Agent Tool 名称在 Provider 协议中发生冲突');
  });

  it('rejects an Agent provider request without an explicit output token limit', () => {
    expect(() => buildAgentProviderRequestBody({
      apiKey: 'secret',
      baseUrl: 'https://api.openai.com/v1',
      providerType: 'openai',
    }, {
      maxOutputTokens: undefined,
      messages: [],
      model: 'gpt-5-mini',
      systemPrompt: 'system',
      tools: [],
    } as never)).toThrow('Agent Provider 请求缺少输出 token 上限');
  });
});
