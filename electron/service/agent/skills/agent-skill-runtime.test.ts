import { beforeAll, describe, expect, it } from 'vitest';

import { createAgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import { createAgentCapabilitySnapshot } from '../capabilities/agent-capability-registry';
import { agentToolRegistry, createAgentToolRegistry } from '../agent-tool-registry';
import { fileListTool, fileStatTool } from '../tools/file-read-tools';
import { getBuiltInAgentTools } from '../tools/built-in-tools';
import {
  builtInAgentSkillRegistry,
  ensureBuiltInAgentCapabilities,
} from './agent-skill-runtime';
import {
  AGENT_SKILL_ACTIVATE_TOOL_NAME,
  AGENT_SKILL_ACTIVATE_TOOL_REGISTRATION_ID,
} from './agent-skill.types';
import { resourceOrganizationSkill } from './agent-skill-catalog';
import { createAgentSkillRegistry } from './agent-skill-registry';
import { resolveAgentSkillActivationResult, skillActivateTool } from './skill-activate-tool';

describe('built-in Agent Skill runtime', () => {
  beforeAll(() => {
    getBuiltInAgentTools().forEach((tool) => {
      if (!agentToolRegistry.get(tool.name)) agentToolRegistry.register(tool);
    });
  });

  it('validates every production schema and rejects duplicate names before registration can mask them', () => {
    const tools = getBuiltInAgentTools();
    expect(new Set(tools.map(tool => tool.name)).size).toBe(tools.length);
    expect(createAgentToolRegistry(tools).createSnapshot().tools).toHaveLength(tools.length);
  });

  it('registers the control Tool and validated built-in catalog idempotently', () => {
    expect(() => ensureBuiltInAgentCapabilities()).not.toThrow();
    expect(() => ensureBuiltInAgentCapabilities()).not.toThrow();

    expect(agentToolRegistry.get(AGENT_SKILL_ACTIVATE_TOOL_NAME)).toMatchObject({
      kind: 'control',
      registrationId: AGENT_SKILL_ACTIVATE_TOOL_REGISTRATION_ID,
    });
    expect(builtInAgentSkillRegistry.get('media-extract-audio')).toMatchObject({
      id: 'media-extract-audio',
      source: 'built-in',
    });

    const runSnapshot = createAgentRunCapabilitySnapshot({
      capabilitySnapshot: createAgentCapabilitySnapshot({
        entries: [
          {
            checkedAt: 1,
            definitionRevision: 'builtin:media.ffmpeg@1',
            id: 'media.ffmpeg',
            scopeIdentity: 'machine',
            state: 'available',
          },
          {
            checkedAt: 1,
            definitionRevision: 'builtin:media.ffprobe@1',
            id: 'media.ffprobe',
            scopeIdentity: 'machine',
            state: 'available',
          },
        ],
        registryRevision: 2,
      }),
      skillSnapshot: builtInAgentSkillRegistry.createRunSnapshot(),
      toolSnapshot: agentToolRegistry.createSnapshot(),
    });
    expect(runSnapshot.getSkillSummary('media-extract-audio')).toMatchObject({
      id: 'media-extract-audio',
    });
    expect(runSnapshot.getSkillActivationEnvelope('media-extract-audio')).toMatchObject({
      skillId: 'media-extract-audio',
    });
    expect(runSnapshot.listTools('media-extract-audio').some(tool => tool.name === 'shell.run')).toBe(false);
  });

  it('loads resource knowledge when the Run has no write Tools without granting any', () => {
    const skills = createAgentSkillRegistry({
      maxActivationTokens: 10_000,
      toolExists: name => Boolean(agentToolRegistry.get(name)),
    });
    skills.register(resourceOrganizationSkill);
    const readTools = createAgentToolRegistry([skillActivateTool, fileListTool, fileStatTool]);
    const runSnapshot = createAgentRunCapabilitySnapshot({
      skillSnapshot: skills.createRunSnapshot(),
      toolSnapshot: readTools.createSnapshot(),
    });

    expect(runSnapshot.getSkillReadiness(resourceOrganizationSkill.id)?.state).toBe('degraded');
    expect(resolveAgentSkillActivationResult(
      { skillId: resourceOrganizationSkill.id },
      { runCapabilitySnapshot: runSnapshot },
    )).toMatchObject({
      data: { instructions: resourceOrganizationSkill.instructions, skillId: resourceOrganizationSkill.id },
      ok: true,
    });
    expect(runSnapshot.listTools(resourceOrganizationSkill.id)).toBe(runSnapshot.listTools());
    expect(runSnapshot.listTools(resourceOrganizationSkill.id).every(tool => tool.risk === 'read')).toBe(true);
    expect(runSnapshot.getTool('node.configure', resourceOrganizationSkill.id)).toBeNull();
    expect(runSnapshot.getTool('directory.create', resourceOrganizationSkill.id)).toBeNull();
  });
});
