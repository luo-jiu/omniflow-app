import { AGENT_BUILT_IN_TYPES, type AgentBuiltInType } from '../../../../src/shared/agent/agent-node-config';
import type { AgentSkillDefinitionV1 } from './agent-skill.types';

// 类型清单由目录配置协议定义。新增类型时需解释作品边界及父归档实际可见的内容。
const organizationRules = {
  DEF: '普通目录关闭归档。是否形成作品取决于内容及用户意图，标签不改变目录类型。',
  COMIC: '漫画通常一卷一目录，保留页序。同一本的图片页不拆分。归档列直属漫画作品和子归档，系列可分层。',
  ASMR: '多音轨、封面、说明及分组可同属一个作品，不按轨拆分。归档展示直属非归档作品，子归档不会像漫画合集那样列出。',
  VIDEO: '单元以排序最前的视频为主媒体，封面字幕随片。多集放进同一单元不会生成多张剧集卡。归档可列直属单元、视频子归档及裸视频，不强制每集包目录。',
  AUDIO: '歌曲单元以排序最前的音频为主媒体，歌词字幕随歌。归档列直属歌曲目录及裸音频，不列子归档。多轨可属同一作品，结合意图区分 ASMR 和歌曲集合。',
  GALLERY: '普通图集可混排直属图片和视频。归档展示直属图集和子归档，不拉平孙级媒体。',
} satisfies Record<AgentBuiltInType, string>;

/** OmniFlow 领域知识可独立阅读；具体整理动作仍使用当前 Run 的有效工具。 */
export const resourceOrganizationSkill: AgentSkillDefinitionV1 = Object.freeze({
  id: 'resource-organization',
  version: '1.0.2',
  source: 'built-in',
  description: '组织 OmniFlow 的漫画、ASMR、视频、音频和图集：判断作品边界、合集层级及散落媒体与伴随文件的归属，配置对应目录。',
  whenToUse: '用户要求整理目录里的内置类型、作品或归档，或需要判断内容归属和展示规则时；仅指定单目录目标配置时可直接使用工具。',
  requiredTools: Object.freeze([]),
  optionalTools: Object.freeze([
    'file.list', 'file.stat', 'file.search', 'file.resolve', 'file.read', 'media.inspect',
    'directory.create', 'node.configure', 'file.rename', 'file.move', 'file.copy',
    'library.batch', 'interaction.request',
  ]),
  instructions: [
    '遵循用户指定的结构和范围。只要求解释、方案或检查时不写入。作品目录用 archiveMode=0，合集用 1。配置只改变该目录的展示与打开方式，不移动内容，不传播给后代。下列归档条目均指直属、同类型目录及明确兼容的裸文件。',
    ...AGENT_BUILT_IN_TYPES.map(type => `${type}：${organizationRules[type]}`),
    '先复用已核实的结果，按需分页查看直属目录。未读完不能断言全部，无配置字段不能推断为普通目录。区分作品与合集，保留未要求改变的其他类型和子归档。',
    '结合共同标识、名称、已有作品结构及必要的说明、歌词或媒体元数据判断散件归属。同目录或时长相似不足以归组。封面、字幕和说明随作品，裸媒体无伴随问题可保留。仅当歧义会改变结果时询问。',
    '仅变更展示时跳过已符合的目录，无需搬动文件。归属明确且任务要求整理时，按需建目录、配置及移动伴随内容。创建和配置分别提交，配置失败保留新节点并核对，不重复创建。排序可能影响主媒体及页序，未实际排序或绑定封面不报告这些动作。',
    '批量逐项核对，保留成功项。超时或提交未知时先核对回执和节点，不盲目重试。界面刷新失败不能推断写入失败。报告无需调整前检查遗漏分组、层级和散件，指出尚不确定的对象。只读时说明限制，不绕过权限。',
  ].join('\n'),
});
