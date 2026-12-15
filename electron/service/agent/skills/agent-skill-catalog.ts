import { AGENT_AUDIO_OUTPUT_FORMATS, DEFAULT_AGENT_AUDIO_OUTPUT_FORMAT } from '../../../../src/shared/agent/agent.types';
import type { AgentSkillDefinitionV1 } from './agent-skill.types';
import { resourceOrganizationSkill } from './resource-organization-skill';

export { resourceOrganizationSkill } from './resource-organization-skill';

/**
 * The first built-in Skill stays deliberately narrow.  It is a recipe for
 * composing the existing media Tools, not a second media executor.
 */
export const mediaExtractAudioSkill: AgentSkillDefinitionV1 = Object.freeze({
  description: '从一个明确的音视频文件中提取音轨，并保存到用户指定的资料库目录，缺省使用当前目录。',
  id: 'media-extract-audio',
  instructions: [
    '只在用户明确要求从一个音视频文件提取音轨时使用本流程。复用选中项或查询结果定位唯一源文件，先用 media.inspect 核对音频流，不能只看后缀。源不可读时更换目的地无效。',
    `用 media.extractAudio，格式限 ${AGENT_AUDIO_OUTPUT_FORMATS.join('、')}，默认 ${DEFAULT_AGENT_AUDIO_OUTPUT_FORMAT}。指定其他格式或有多个候选时先澄清。默认保存当前资料库目录，指定目录用 directoryPath 或 parentId，不存在时说明，不擅自新建或改投本机。本机目标用 local。`,
    '依据回执核对输出，必要时重新用 file.list 或 file.stat 感知。用户还要求改名、移动等步骤时继续完成完整目标。内置流程不适用时，只能使用本轮获准的替代工具，仍需核对来源、权限和保存结果。',
    '只有用户明确要求删除资料库源文件，且提取成功、输出保存已核对后，才可用本轮获准的 file.delete 将源文件移入回收站。提取失败、取消或保存结果未知时保留源文件，不得删除。',
  ].join('\n'),
  optionalTools: Object.freeze([
    'file.search', 'file.resolve',
    'interaction.request',
    'file.delete',
    'shell.run', 'file.stage', 'file.publish', 'file.upload',
  ]),
  requiredTools: Object.freeze([
    'file.list',
    'file.stat',
    'media.inspect',
    'media.extractAudio',
  ]),
  source: 'built-in',
  version: '2.0.1',
  whenToUse: '用户要求从当前已打开或选中的单个音视频文件提取音频时。',
});

const BUILT_IN_AGENT_SKILLS: readonly AgentSkillDefinitionV1[] = Object.freeze([
  mediaExtractAudioSkill,
  resourceOrganizationSkill,
]);

/** Return a fresh array so callers cannot mutate the catalog projection. */
export function getBuiltInAgentSkills(): AgentSkillDefinitionV1[] {
  return BUILT_IN_AGENT_SKILLS.map(skill => ({
    ...skill,
    optionalTools: [...skill.optionalTools],
    requiredTools: [...skill.requiredTools],
  }));
}
