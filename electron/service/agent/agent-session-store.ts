import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isAIServiceReasoningEffort } from '../../../src/shared/ai-model-catalog';
import { normalizeAgentSessionGroupInput, normalizeAgentSessionPermissionMode,
  type AgentSessionGroup, type AgentSessionGroupInput, type AgentSessionDirectorySummary,
  type AgentSessionListFilter, type AgentSessionOrganizationInput, type AgentLibraryAccessSnapshot,
} from '../../../src/shared/agent/agent-session-management';
import { normalizeAgentContextUsage, type AgentContextUsageSnapshot } from '../../../src/shared/agent/agent-context-usage';
import path from 'node:path';
import sqlite3 from 'sqlite3';

import {
  AGENT_FILE_PUBLISH_PREPARED_ACTION_KIND,
  AGENT_FILE_PUBLISH_PREPARED_ACTION_VERSION,
  AGENT_FILE_STAGE_PREPARED_ACTION_KIND,
  AGENT_FILE_STAGE_PREPARED_ACTION_VERSION,
  AGENT_FILE_UPLOAD_PREPARED_ACTION_KIND,
  AGENT_FILE_UPLOAD_PREPARED_ACTION_VERSION,
  AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_KIND,
  AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_VERSION,
  AGENT_PREPARED_ACTION_PUBLIC_IDENTITIES,
  AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND,
  AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_KIND,
  type AgentActionPreview,
  type AgentAppContext,
  type AgentAssistantItemSnapshot,
  type AgentAssistantStatus,
  type AgentInteractionRequest,
  type AgentInteractionResponse,
  type AgentInteractionStatus,
  type AgentMessage,
  type AgentNonAssistantMessage,
  type AgentOwnerScope,
  type AgentPluginToolSource,
  type AgentPluginOperationReconcileRequest,
  type AgentPreparedActionPublic,
  type AgentReasoningEffort,
  type AgentRunPlanSnapshot,
  type AgentRunSnapshot,
  type AgentRunStatus,
  type AgentSessionCursor,
  type AgentSessionPage,
  type AgentSessionSnapshot,
  type AgentSessionSummary,
  type AgentToolApprovalStatus,
  type AgentToolActivitySnapshot,
  type AgentToolActivityStatus,
  type AgentToolProgress,
  type AgentToolResult,
} from '../../../src/shared/agent/agent.types';
import { sanitizeAgentSensitiveValue } from './agent-sensitive-data';
import { normalizeAgentOwnerScope } from '../../../src/shared/agent/agent-owner-scope';
import {
  AGENT_SHELL_FORBIDDEN_ENVIRONMENT_NAMES,
  AGENT_SHELL_FORBIDDEN_ENVIRONMENT_PREFIXES,
  AGENT_SHELL_MAX_COMMAND_BYTES,
  AGENT_SHELL_MAX_CWD_BYTES,
  AGENT_SHELL_MAX_ENVIRONMENT_BYTES,
  AGENT_SHELL_MAX_ENVIRONMENT_ENTRIES,
  AGENT_SHELL_MAX_TIMEOUT_MS,
  AGENT_SHELL_PREPARED_ACTION_VERSION,
  AGENT_SHELL_RUN_TOOL_NAME,
  AGENT_SHELL_SENSITIVE_ENVIRONMENT_NAME_PARTS,
} from '../../../src/shared/agent/shell/agent-shell.types';
import {
  normalizeAgentInteractionRequest,
  normalizeAgentInteractionResponse,
} from './agent-interaction-model';
import {
  parseAgentConversationSummary,
  serializeAgentConversationSummary,
} from './agent-conversation-summary';
import { normalizeAgentPreparedActionPublicForMain } from './agent-prepared-action';
import { parseStoredAgentRunPlan } from './agent-plan-model';
import type { AgentToolKind } from './agent-tool-registry';
import { MAX_PLUGIN_TOOL_SOURCE_BYTES, PLUGIN_TOOL_SOURCE_FIELDS, normalizeAgentPluginToolSource } from './agent-plugin-source';
import { agentDatabaseSchemaCoordinator } from './storage/agent-database-schema-coordinator';

export const AGENT_SESSION_SCHEMA_VERSION = 2;
const INTERMEDIATE_APPROVAL_SCHEMA_VERSION = 3;
const MAX_SESSION_TITLE_LENGTH = 80;
const MAX_SEARCH_LENGTH = 120;
const SESSION_PAGE_SIZE = 50;
const MAX_CONTEXT_CHECKPOINT_ID_LENGTH = 200;
const MAX_CONTEXT_CHECKPOINT_PROFILE_ID_LENGTH = 200;
const MAX_CONTEXT_CHECKPOINT_MODEL_LENGTH = 500;
const MAX_CONTEXT_CHECKPOINT_SUMMARY_BYTES = 64 * 1024;
const MAX_ASSISTANT_ITEM_ID_LENGTH = 200;
const MAX_SAFE_SQLITE_AGENT_ID = Number.MAX_SAFE_INTEGER;
function sqlText(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

const PREPARED_ACTION_SUPPORTED_IDENTITY_SQL = AGENT_PREPARED_ACTION_PUBLIC_IDENTITIES
  .map(identity => `(
    json_extract(NEW.prepared_action_json, '$.kind') = ${sqlText(identity.kind)}
    AND CAST(json_extract(NEW.prepared_action_json, '$.version') AS INTEGER) = ${identity.version}
  )`)
  .join(' OR ');
const PREPARED_ACTION_OUTPUT_FILE_NAME_CONTROL_SQL = Array.from(
  { length: 32 },
  (_, code) => `instr(
            CAST(json_extract(NEW.prepared_action_json, '$.outputFileName') AS BLOB),
            X'${code.toString(16).padStart(2, '0')}'
          ) > 0`,
).join('\n          OR ');
const PREPARED_ACTION_TARGET_LABEL_CONTROL_SQL = Array.from(
  { length: 32 },
  (_, code) => `instr(
            CAST(json_extract(NEW.prepared_action_json, '$.targetLabel') AS BLOB),
            X'${code.toString(16).padStart(2, '0')}'
          ) > 0`,
).join('\n          OR ');
const PREPARED_ACTION_TRIM_CHARACTERS_SQL = [
  9, 10, 11, 12, 13, 32, 160, 5_760,
  8_192, 8_193, 8_194, 8_195, 8_196, 8_197, 8_198, 8_199, 8_200, 8_201, 8_202,
  8_232, 8_233, 8_239, 8_287, 12_288, 65_279,
].map(code => `char(${code})`).join(' || ');
const PREPARED_ACTION_JSON_WITHOUT_ESCAPED_BACKSLASHES_SQL =
  "replace(NEW.prepared_action_json, char(92) || char(92), '')";

function preparedActionTextControlSql(jsonPath: string): string {
  return Array.from(
    { length: 32 },
    (_, code) => `instr(
      CAST(json_extract(NEW.prepared_action_json, ${sqlText(jsonPath)}) AS BLOB),
      X'${code.toString(16).padStart(2, '0')}'
    ) > 0`,
  ).join('\n    OR ');
}

function preparedActionBoundedTextInvalidSql(
  jsonPath: string,
  maximumCharacters: number,
): string {
  const value = `json_extract(NEW.prepared_action_json, ${sqlText(jsonPath)})`;
  return `
    COALESCE(json_type(NEW.prepared_action_json, ${sqlText(jsonPath)}), '') <> 'text'
    OR trim(${value}) = ''
    OR ${value} <> trim(${value}, ${PREPARED_ACTION_TRIM_CHARACTERS_SQL})
    OR length(${value}) > ${maximumCharacters}
    OR (${preparedActionTextControlSql(jsonPath)})
  `;
}

function preparedActionFileNameInvalidSql(jsonPath: string): string {
  const value = `json_extract(NEW.prepared_action_json, ${sqlText(jsonPath)})`;
  return `
    ${preparedActionBoundedTextInvalidSql(jsonPath, 255)}
    OR ${value} IN ('.', '..')
    OR instr(${value}, '/') > 0
    OR instr(${value}, char(92)) > 0
  `;
}

const FILE_STAGE_PREPARED_ACTION_INVALID_SQL = `
  COALESCE(json_type(NEW.prepared_action_json, '$.sourceKind'), '') <> 'text'
  OR json_extract(NEW.prepared_action_json, '$.sourceKind')
    NOT IN ('local-picker', 'local-path', 'library-node')
  OR (${preparedActionBoundedTextInvalidSql('$.targetLabel', 500)})
  OR (
    json_extract(NEW.prepared_action_json, '$.sourceKind') = 'local-picker'
    AND (
      EXISTS (
        SELECT 1 FROM json_each(NEW.prepared_action_json) AS field
        WHERE field.key NOT IN ('kind', 'sourceKind', 'targetLabel', 'version')
      )
      OR (SELECT COUNT(*) FROM json_each(NEW.prepared_action_json)) <> 4
    )
  )
  OR (
    json_extract(NEW.prepared_action_json, '$.sourceKind') = 'local-path'
    AND (
      EXISTS (
        SELECT 1 FROM json_each(NEW.prepared_action_json) AS field
        WHERE field.key NOT IN (
          'kind', 'sourceDisplayName', 'sourceIdentity', 'sourceKind', 'sourcePath',
          'sourceSizeBytes', 'targetLabel', 'version'
        )
      )
      OR (SELECT COUNT(*) FROM json_each(NEW.prepared_action_json)) <> 8
      OR (${preparedActionFileNameInvalidSql('$.sourceDisplayName')})
      OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceIdentity'), '') <> 'text'
      OR length(json_extract(NEW.prepared_action_json, '$.sourceIdentity')) <> 71
      OR substr(json_extract(NEW.prepared_action_json, '$.sourceIdentity'), 1, 7) <> 'sha256:'
      OR substr(json_extract(NEW.prepared_action_json, '$.sourceIdentity'), 8) GLOB '*[^0-9a-f]*'
      OR (${preparedActionBoundedTextInvalidSql('$.sourcePath', 4096)})
      OR length(CAST(json_extract(NEW.prepared_action_json, '$.sourcePath') AS BLOB)) > 4096
      OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceSizeBytes'), '') <> 'integer'
      OR CAST(json_extract(NEW.prepared_action_json, '$.sourceSizeBytes') AS INTEGER) < 0
      OR CAST(json_extract(NEW.prepared_action_json, '$.sourceSizeBytes') AS INTEGER)
        > ${MAX_SAFE_SQLITE_AGENT_ID}
    )
  )
  OR (
    json_extract(NEW.prepared_action_json, '$.sourceKind') = 'library-node'
    AND (
      EXISTS (
        SELECT 1 FROM json_each(NEW.prepared_action_json) AS field
        WHERE field.key NOT IN (
          'kind', 'libraryId', 'sourceDisplayName', 'sourceIdentity', 'sourceKind',
          'sourceNodeId', 'sourceSizeBytes', 'targetLabel', 'version'
        )
      )
      OR (SELECT COUNT(*) FROM json_each(NEW.prepared_action_json)) <> 9
      OR COALESCE(json_type(NEW.prepared_action_json, '$.libraryId'), '') <> 'integer'
      OR CAST(json_extract(NEW.prepared_action_json, '$.libraryId') AS INTEGER) <= 0
      OR CAST(json_extract(NEW.prepared_action_json, '$.libraryId') AS INTEGER) > ${MAX_SAFE_SQLITE_AGENT_ID}
      OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceNodeId'), '') <> 'integer'
      OR CAST(json_extract(NEW.prepared_action_json, '$.sourceNodeId') AS INTEGER) <= 0
      OR CAST(json_extract(NEW.prepared_action_json, '$.sourceNodeId') AS INTEGER) > ${MAX_SAFE_SQLITE_AGENT_ID}
      OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceSizeBytes'), '') <> 'integer'
      OR CAST(json_extract(NEW.prepared_action_json, '$.sourceSizeBytes') AS INTEGER) < 0
      OR CAST(json_extract(NEW.prepared_action_json, '$.sourceSizeBytes') AS INTEGER) > ${MAX_SAFE_SQLITE_AGENT_ID}
      OR (${preparedActionFileNameInvalidSql('$.sourceDisplayName')})
      OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceIdentity'), '') <> 'text'
      OR length(json_extract(NEW.prepared_action_json, '$.sourceIdentity')) <> 71
      OR substr(json_extract(NEW.prepared_action_json, '$.sourceIdentity'), 1, 7) <> 'sha256:'
      OR substr(json_extract(NEW.prepared_action_json, '$.sourceIdentity'), 8) GLOB '*[^0-9a-f]*'
    )
  )
`;

const FILE_UPLOAD_PREPARED_ACTION_INVALID_SQL = `
  EXISTS (
    SELECT 1 FROM json_each(NEW.prepared_action_json) AS field
    WHERE field.key NOT IN (
      'conflictPolicy', 'kind', 'libraryId', 'outputFileName', 'parentId', 'providerId',
      'sourceDisplayName', 'sourceIdentity', 'sourceKind', 'sourcePath', 'sourceSizeBytes',
      'targetLabel', 'version'
    )
  )
  OR (SELECT COUNT(*) FROM json_each(NEW.prepared_action_json)) <> 13
  OR COALESCE(json_type(NEW.prepared_action_json, '$.conflictPolicy'), '') <> 'text'
  OR json_extract(NEW.prepared_action_json, '$.conflictPolicy') NOT IN ('fail', 'rename')
  OR COALESCE(json_type(NEW.prepared_action_json, '$.libraryId'), '') <> 'integer'
  OR CAST(json_extract(NEW.prepared_action_json, '$.libraryId') AS INTEGER) <= 0
  OR CAST(json_extract(NEW.prepared_action_json, '$.libraryId') AS INTEGER)
    > ${MAX_SAFE_SQLITE_AGENT_ID}
  OR (${preparedActionFileNameInvalidSql('$.outputFileName')})
  OR COALESCE(json_type(NEW.prepared_action_json, '$.parentId'), '') <> 'integer'
  OR CAST(json_extract(NEW.prepared_action_json, '$.parentId') AS INTEGER) <= 0
  OR CAST(json_extract(NEW.prepared_action_json, '$.parentId') AS INTEGER)
    > ${MAX_SAFE_SQLITE_AGENT_ID}
  OR (${preparedActionBoundedTextInvalidSql('$.providerId', 128)})
  OR json_extract(NEW.prepared_action_json, '$.providerId') GLOB '*[^A-Za-z0-9._:-]*'
  OR substr(json_extract(NEW.prepared_action_json, '$.providerId'), 1, 1) GLOB '[^A-Za-z0-9]'
  OR (${preparedActionFileNameInvalidSql('$.sourceDisplayName')})
  OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceIdentity'), '') <> 'text'
  OR length(json_extract(NEW.prepared_action_json, '$.sourceIdentity')) <> 71
  OR substr(json_extract(NEW.prepared_action_json, '$.sourceIdentity'), 1, 7) <> 'sha256:'
  OR substr(json_extract(NEW.prepared_action_json, '$.sourceIdentity'), 8) GLOB '*[^0-9a-f]*'
  OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceKind'), '') <> 'text'
  OR json_extract(NEW.prepared_action_json, '$.sourceKind') <> 'local-path'
  OR (${preparedActionBoundedTextInvalidSql('$.sourcePath', 4096)})
  OR length(CAST(json_extract(NEW.prepared_action_json, '$.sourcePath') AS BLOB)) > 4096
  OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceSizeBytes'), '') <> 'integer'
  OR CAST(json_extract(NEW.prepared_action_json, '$.sourceSizeBytes') AS INTEGER) < 0
  OR CAST(json_extract(NEW.prepared_action_json, '$.sourceSizeBytes') AS INTEGER)
    > ${MAX_SAFE_SQLITE_AGENT_ID}
  OR (${preparedActionBoundedTextInvalidSql('$.targetLabel', 500)})
`;

const FILE_PUBLISH_SOURCE_PATH_SQL =
  "json_extract(NEW.prepared_action_json, '$.sourcePath')";
const FILE_PUBLISH_CONTENT_HASH_SQL =
  "json_extract(NEW.prepared_action_json, '$.contentHash')";
const FILE_PUBLISH_PREPARED_ACTION_INVALID_SQL = `
  COALESCE(json_type(NEW.prepared_action_json, '$.destinationKind'), '') <> 'text'
  OR json_extract(NEW.prepared_action_json, '$.destinationKind') NOT IN ('local-save-as', 'library')
  OR COALESCE(json_type(NEW.prepared_action_json, '$.contentHash'), '') <> 'text'
  OR length(${FILE_PUBLISH_CONTENT_HASH_SQL}) <> 71
  OR substr(${FILE_PUBLISH_CONTENT_HASH_SQL}, 1, 7) <> 'sha256:'
  OR substr(${FILE_PUBLISH_CONTENT_HASH_SQL}, 8) GLOB '*[^0-9a-f]*'
  OR (${preparedActionFileNameInvalidSql('$.displayName')})
  OR COALESCE(json_type(NEW.prepared_action_json, '$.sizeBytes'), '') <> 'integer'
  OR CAST(json_extract(NEW.prepared_action_json, '$.sizeBytes') AS INTEGER) < 0
  OR CAST(json_extract(NEW.prepared_action_json, '$.sizeBytes') AS INTEGER)
    > ${MAX_SAFE_SQLITE_AGENT_ID}
  OR COALESCE(json_type(NEW.prepared_action_json, '$.sourcePath'), '') <> 'text'
  OR ${FILE_PUBLISH_SOURCE_PATH_SQL} <> trim(
    ${FILE_PUBLISH_SOURCE_PATH_SQL},
    ${PREPARED_ACTION_TRIM_CHARACTERS_SQL}
  )
  OR length(CAST(${FILE_PUBLISH_SOURCE_PATH_SQL} AS BLOB)) > 1024
  OR length(${FILE_PUBLISH_SOURCE_PATH_SQL}) <= 7
  OR substr(${FILE_PUBLISH_SOURCE_PATH_SQL}, 1, 7) <> 'output/'
  OR instr(${FILE_PUBLISH_SOURCE_PATH_SQL}, char(92)) > 0
  OR instr(${FILE_PUBLISH_SOURCE_PATH_SQL}, '//') > 0
  OR ${FILE_PUBLISH_SOURCE_PATH_SQL} GLOB '*/./*'
  OR ${FILE_PUBLISH_SOURCE_PATH_SQL} GLOB '*/../*'
  OR substr(${FILE_PUBLISH_SOURCE_PATH_SQL}, -2) = '/.'
  OR substr(${FILE_PUBLISH_SOURCE_PATH_SQL}, -3) = '/..'
  OR (${preparedActionTextControlSql('$.sourcePath')})
  OR (${preparedActionFileNameInvalidSql('$.suggestedFileName')})
  OR (${preparedActionBoundedTextInvalidSql('$.targetLabel', 500)})
  OR EXISTS (
    SELECT 1
    FROM json_each(NEW.prepared_action_json) AS field
    WHERE field.key NOT IN (
      'contentHash', 'destinationKind', 'displayName', 'kind', 'sizeBytes',
      'sourcePath', 'suggestedFileName', 'targetLabel', 'version',
      'conflictPolicy', 'libraryId', 'parentId', 'providerId'
    )
  )
  OR (
    json_extract(NEW.prepared_action_json, '$.destinationKind') = 'local-save-as'
    AND (SELECT COUNT(*) FROM json_each(NEW.prepared_action_json)) <> 9
  )
  OR (
    json_extract(NEW.prepared_action_json, '$.destinationKind') = 'library'
    AND (
      (SELECT COUNT(*) FROM json_each(NEW.prepared_action_json)) <> 13
      OR COALESCE(json_type(NEW.prepared_action_json, '$.conflictPolicy'), '') <> 'text'
      OR json_extract(NEW.prepared_action_json, '$.conflictPolicy') NOT IN ('fail', 'rename')
      OR COALESCE(json_type(NEW.prepared_action_json, '$.libraryId'), '') <> 'integer'
      OR CAST(json_extract(NEW.prepared_action_json, '$.libraryId') AS INTEGER) <= 0
      OR CAST(json_extract(NEW.prepared_action_json, '$.libraryId') AS INTEGER) > ${MAX_SAFE_SQLITE_AGENT_ID}
      OR COALESCE(json_type(NEW.prepared_action_json, '$.parentId'), '') <> 'integer'
      OR CAST(json_extract(NEW.prepared_action_json, '$.parentId') AS INTEGER) <= 0
      OR CAST(json_extract(NEW.prepared_action_json, '$.parentId') AS INTEGER) > ${MAX_SAFE_SQLITE_AGENT_ID}
      OR (${preparedActionBoundedTextInvalidSql('$.providerId', 128)})
      OR json_extract(NEW.prepared_action_json, '$.providerId') GLOB '*[^A-Za-z0-9._:-]*'
      OR substr(json_extract(NEW.prepared_action_json, '$.providerId'), 1, 1) GLOB '[^A-Za-z0-9]'
    )
  )
`;

function sqlList(values: readonly string[]): string {
  return values.map(sqlText).join(', ');
}

function safeJsonFieldSql(
  sourceSql: string,
  pathSql: string,
  expectedType: 'array' | 'object',
): string {
  const fallback = expectedType === 'array' ? '[]' : '{}';
  return `CASE
    WHEN json_type(${sourceSql}, ${sqlText(pathSql)}) = '${expectedType}'
    THEN json_extract(${sourceSql}, ${sqlText(pathSql)})
    ELSE '${fallback}'
  END`;
}

function strictJsonObjectInvalidSql(sourceSql: string, fields: readonly string[]): string {
  return `(
    json_type(${sourceSql}) <> 'object'
    OR EXISTS (
      SELECT 1
      FROM json_each(${sourceSql}) AS strict_field
      WHERE strict_field.key NOT IN (${sqlList(fields)})
    )
    OR (SELECT COUNT(*) FROM json_each(${sourceSql})) <> ${fields.length}
  )`;
}

const PLUGIN_RENAME_SOURCE_SQL = `CASE WHEN json_valid(NEW.plugin_source_json) THEN NEW.plugin_source_json ELSE '{}' END`;
const PLUGIN_RENAME_ACTION_IDENTITY_SQL = `COALESCE((
  json_extract(NEW.prepared_action_json, '$.kind') = ${sqlText(AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND)}
  AND NEW.plugin_source_json IS NOT NULL
  AND json_valid(NEW.plugin_source_json) = 1
  AND NEW.tool_kind = 'business'
  AND json_extract(${PLUGIN_RENAME_SOURCE_SQL}, '$.toolId') = NEW.tool_name
  AND json_extract(NEW.prepared_action_json, '$.pluginId') = json_extract(${PLUGIN_RENAME_SOURCE_SQL}, '$.pluginId')
  AND json_extract(NEW.prepared_action_json, '$.pluginVersion') = json_extract(${PLUGIN_RENAME_SOURCE_SQL}, '$.pluginVersion')
  AND json_extract(NEW.prepared_action_json, '$.packageFingerprint') = json_extract(${PLUGIN_RENAME_SOURCE_SQL}, '$.packageFingerprint')
  AND json_type(NEW.prepared_action_json, '$.libraryId') = 'integer'
  AND json_extract(NEW.prepared_action_json, '$.libraryId') = (
    SELECT sessions.library_id FROM agent_runs AS runs
    JOIN agent_sessions AS sessions ON sessions.id = runs.session_id
    WHERE runs.id = NEW.run_id
  )
), 0)`;
const PLUGIN_RENAME_ITEMS_SQL = safeJsonFieldSql('NEW.prepared_action_json', '$.items', 'array');
const PLUGIN_RENAME_ITEM_SQL = `CASE WHEN rename_item.type = 'object' THEN rename_item.value ELSE '{}' END`;
function invalidRenameItemNameSql(field: 'oldName' | 'newName'): string {
  const value = `json_extract(${PLUGIN_RENAME_ITEM_SQL}, '$.${field}')`;
  return `COALESCE(json_type(${PLUGIN_RENAME_ITEM_SQL}, '$.${field}'), '') <> 'text'
    OR (${invalidCanonicalShellTextSql(value, 240)})
    OR ${value} IN ('.', '..') OR instr(${value}, '/') > 0 OR instr(${value}, char(92)) > 0`;
}
const PLUGIN_RENAME_PREPARED_ACTION_INVALID_SQL = `
  NOT (${PLUGIN_RENAME_ACTION_IDENTITY_SQL})
  OR ${strictJsonObjectInvalidSql('NEW.prepared_action_json', ['kind', 'version', 'libraryId', 'operationId', 'pluginId', 'pluginVersion', 'packageFingerprint', 'items'])}
  OR COALESCE(json_type(NEW.prepared_action_json, '$.operationId'), '') <> 'text'
  OR length(json_extract(NEW.prepared_action_json, '$.operationId')) <> 36
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 9, 1) <> '-'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 14, 1) <> '-'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 19, 1) <> '-'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 24, 1) <> '-'
  OR length(replace(json_extract(NEW.prepared_action_json, '$.operationId'), '-', '')) <> 32
  OR replace(json_extract(NEW.prepared_action_json, '$.operationId'), '-', '') GLOB '*[^0-9a-f]*'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 15, 1) NOT BETWEEN '1' AND '8'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 20, 1) NOT IN ('8', '9', 'a', 'b')
  OR COALESCE(json_type(NEW.prepared_action_json, '$.items'), '') <> 'array'
  OR json_array_length(${PLUGIN_RENAME_ITEMS_SQL}) NOT BETWEEN 1 AND 50
  OR EXISTS (
    SELECT 1 FROM json_each(${PLUGIN_RENAME_ITEMS_SQL}) AS rename_item
    WHERE rename_item.type <> 'object'
      OR ${strictJsonObjectInvalidSql(PLUGIN_RENAME_ITEM_SQL, ['nodeId', 'parentId', 'oldName', 'newName'])}
      OR COALESCE(json_type(${PLUGIN_RENAME_ITEM_SQL}, '$.nodeId'), '') <> 'integer'
      OR json_extract(${PLUGIN_RENAME_ITEM_SQL}, '$.nodeId') NOT BETWEEN 1 AND ${MAX_SAFE_SQLITE_AGENT_ID}
      OR COALESCE(json_type(${PLUGIN_RENAME_ITEM_SQL}, '$.parentId'), '') <> 'integer'
      OR json_extract(${PLUGIN_RENAME_ITEM_SQL}, '$.parentId') NOT BETWEEN 1 AND ${MAX_SAFE_SQLITE_AGENT_ID}
      OR ${invalidRenameItemNameSql('oldName')}
      OR ${invalidRenameItemNameSql('newName')}
      OR json_extract(${PLUGIN_RENAME_ITEM_SQL}, '$.oldName') = json_extract(${PLUGIN_RENAME_ITEM_SQL}, '$.newName')
  )
  OR EXISTS (
    SELECT 1 FROM json_each(${PLUGIN_RENAME_ITEMS_SQL}) AS rename_item
    GROUP BY json_extract(${PLUGIN_RENAME_ITEM_SQL}, '$.nodeId') HAVING COUNT(*) > 1
  )
  OR EXISTS (
    SELECT 1 FROM json_each(${PLUGIN_RENAME_ITEMS_SQL}) AS rename_item
    GROUP BY json_extract(${PLUGIN_RENAME_ITEM_SQL}, '$.parentId'), json_extract(${PLUGIN_RENAME_ITEM_SQL}, '$.newName') HAVING COUNT(*) > 1
  )
`;

const PLUGIN_FILE_OUTPUT_ACTION_IDENTITY_SQL = PLUGIN_RENAME_ACTION_IDENTITY_SQL.replace(sqlText(AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND), sqlText(AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_KIND));
const PLUGIN_FILE_OUTPUT_PREPARED_ACTION_INVALID_SQL = `
  NOT (${PLUGIN_FILE_OUTPUT_ACTION_IDENTITY_SQL})
  OR ${strictJsonObjectInvalidSql('NEW.prepared_action_json', ['kind', 'version', 'libraryId', 'operationId', 'pluginId', 'pluginVersion', 'packageFingerprint', 'sourceNodeId', 'parentId', 'fileName', 'providerId', 'mediaType', 'sizeBytes', 'sha256'])}
  OR COALESCE(json_type(NEW.prepared_action_json, '$.operationId'), '') <> 'text'
  OR length(json_extract(NEW.prepared_action_json, '$.operationId')) <> 36
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 9, 1) <> '-'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 14, 1) <> '-'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 19, 1) <> '-'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 24, 1) <> '-'
  OR length(replace(json_extract(NEW.prepared_action_json, '$.operationId'), '-', '')) <> 32
  OR replace(json_extract(NEW.prepared_action_json, '$.operationId'), '-', '') GLOB '*[^0-9a-f]*'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 15, 1) NOT BETWEEN '1' AND '8'
  OR substr(json_extract(NEW.prepared_action_json, '$.operationId'), 20, 1) NOT IN ('8', '9', 'a', 'b')
  OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceNodeId'), '') <> 'integer'
  OR json_extract(NEW.prepared_action_json, '$.sourceNodeId') NOT BETWEEN 1 AND ${MAX_SAFE_SQLITE_AGENT_ID}
  OR COALESCE(json_type(NEW.prepared_action_json, '$.parentId'), '') <> 'integer'
  OR json_extract(NEW.prepared_action_json, '$.parentId') NOT BETWEEN 1 AND ${MAX_SAFE_SQLITE_AGENT_ID}
  OR COALESCE(json_type(NEW.prepared_action_json, '$.sizeBytes'), '') <> 'integer'
  OR json_extract(NEW.prepared_action_json, '$.sizeBytes') NOT BETWEEN 1 AND 1048576
  OR COALESCE(json_type(NEW.prepared_action_json, '$.sha256'), '') <> 'text'
  OR length(json_extract(NEW.prepared_action_json, '$.sha256')) <> 64
  OR json_extract(NEW.prepared_action_json, '$.sha256') GLOB '*[^0-9a-f]*'
  OR COALESCE(json_type(NEW.prepared_action_json, '$.fileName'), '') <> 'text'
  OR (${invalidCanonicalShellTextSql("json_extract(NEW.prepared_action_json, '$.fileName')", 240)})
  OR instr(json_extract(NEW.prepared_action_json, '$.fileName'), '/') > 0
  OR instr(json_extract(NEW.prepared_action_json, '$.fileName'), char(92)) > 0
  OR json_extract(NEW.prepared_action_json, '$.fileName') GLOB '*[<>:"|?*]*'
  OR COALESCE(json_type(NEW.prepared_action_json, '$.providerId'), '') <> 'text'
  OR length(json_extract(NEW.prepared_action_json, '$.providerId')) NOT BETWEEN 1 AND 128
  OR json_extract(NEW.prepared_action_json, '$.providerId') GLOB '*[^A-Za-z0-9._:-]*'
  OR substr(json_extract(NEW.prepared_action_json, '$.providerId'), 1, 1) NOT GLOB '[A-Za-z0-9]'
  OR NOT (COALESCE(json_extract(NEW.prepared_action_json, '$.mediaType'), '') = 'text/csv' AND length(json_extract(NEW.prepared_action_json, '$.fileName')) > 4 AND substr(json_extract(NEW.prepared_action_json, '$.fileName'), -4) = '.csv'
    OR COALESCE(json_extract(NEW.prepared_action_json, '$.mediaType'), '') = 'application/json' AND length(json_extract(NEW.prepared_action_json, '$.fileName')) > 5 AND substr(json_extract(NEW.prepared_action_json, '$.fileName'), -5) = '.json')
`;

function containsShellControlCharacterSql(valueSql: string): string {
  return [...Array.from({ length: 32 }, (_, code) => code), 127]
    .map(code => `instr(
      CAST(${valueSql} AS BLOB),
      X'${code.toString(16).padStart(2, '0')}'
    ) > 0`)
    .join('\n      OR ');
}

function invalidCanonicalShellTextSql(valueSql: string, maximumBytes: number): string {
  return `(
    length(CAST(${valueSql} AS BLOB)) = 0
    OR length(CAST(${valueSql} AS BLOB)) > ${maximumBytes}
    OR ${valueSql} <> trim(${valueSql}, ${PREPARED_ACTION_TRIM_CHARACTERS_SQL})
    OR ${containsShellControlCharacterSql(valueSql)}
  )`;
}

function invalidShellSha256Sql(valueSql: string): string {
  return `(
    length(CAST(${valueSql} AS BLOB)) <> 71
    OR substr(${valueSql}, 1, 7) <> 'sha256:'
    OR substr(${valueSql}, 8) GLOB '*[^0-9a-f]*'
  )`;
}

function invalidShellVersionedIdentitySql(valueSql: string): string {
  const separatorSql = `instr(${valueSql}, ':')`;
  const versionSql = `substr(${valueSql}, 2, ${separatorSql} - 2)`;
  const digestSql = `substr(${valueSql}, ${separatorSql} + 1)`;
  return `(
    length(CAST(${valueSql} AS BLOB)) > 80
    OR substr(${valueSql}, 1, 1) <> 'v'
    OR ${separatorSql} <> length(${valueSql}) - 64
    OR length(${versionSql}) = 0
    OR substr(${versionSql}, 1, 1) NOT GLOB '[1-9]'
    OR ${versionSql} GLOB '*[^0-9]*'
    OR length(CAST(${digestSql} AS BLOB)) <> 64
    OR ${digestSql} GLOB '*[^0-9a-f]*'
  )`;
}

function invalidShellIdentifierSql(valueSql: string): string {
  return `(
    length(CAST(${valueSql} AS BLOB)) = 0
    OR length(CAST(${valueSql} AS BLOB)) > 128
    OR substr(${valueSql}, 1, 1) NOT GLOB '[a-z0-9]'
    OR substr(${valueSql}, -1, 1) NOT GLOB '[a-z0-9]'
    OR ${valueSql} GLOB '*[^a-z0-9._-]*'
    OR ${valueSql} GLOB '*[._-][._-]*'
  )`;
}

function invalidShellLogicalPathSql(valueSql: string): string {
  const portableReservedSegments = [
    'aux',
    ...Array.from({ length: 9 }, (_, index) => `com${index + 1}`),
    'con',
    ...Array.from({ length: 9 }, (_, index) => `lpt${index + 1}`),
    'nul',
    'prn',
  ];
  const wrappedLowerPathSql = `lower('/' || ${valueSql} || '/')`;
  return `(
    length(CAST(${valueSql} AS BLOB)) = 0
    OR length(CAST(${valueSql} AS BLOB)) > ${AGENT_SHELL_MAX_CWD_BYTES}
    OR ${containsShellControlCharacterSql(valueSql)}
    OR instr(${valueSql}, char(92)) > 0
    OR instr(${valueSql}, ':') > 0
    OR instr(${valueSql}, '<') > 0
    OR instr(${valueSql}, '>') > 0
    OR instr(${valueSql}, '"') > 0
    OR instr(${valueSql}, '|') > 0
    OR instr(${valueSql}, '?') > 0
    OR instr(${valueSql}, '*') > 0
    OR ${valueSql} GLOB '*[. ]'
    OR ${valueSql} GLOB '*[. ]/*'
    OR ${portableReservedSegments.map(segment => `(
      ${wrappedLowerPathSql} LIKE ${sqlText(`%/${segment}/%`)}
      OR ${wrappedLowerPathSql} LIKE ${sqlText(`%/${segment}.%`)}
    )`).join('\n    OR ')}
    OR instr('/' || ${valueSql} || '/', '//') > 0
    OR instr('/' || ${valueSql} || '/', '/./') > 0
    OR instr('/' || ${valueSql} || '/', '/../') > 0
    OR NOT (
      ${valueSql} IN ('home', 'input', 'output', 'tmp', 'work')
      OR ${valueSql} GLOB 'home/*'
      OR ${valueSql} GLOB 'input/*'
      OR ${valueSql} GLOB 'output/*'
      OR ${valueSql} GLOB 'tmp/*'
      OR ${valueSql} GLOB 'work/*'
    )
  )`;
}

/**
 * Host cwd is a user-requested projection, not a resolved filesystem binding.
 * Keep the SQL guard deliberately structural; main performs the authoritative
 * platform-specific existence, symlink and canonical-path checks immediately
 * before execution.
 */
function invalidShellHostPathSql(valueSql: string): string {
  const normalizedSeparators = `replace(${valueSql}, char(92), '/')`;
  return `(
    length(CAST(${valueSql} AS BLOB)) = 0
    OR length(CAST(${valueSql} AS BLOB)) > ${AGENT_SHELL_MAX_CWD_BYTES}
    OR ${valueSql} <> trim(${valueSql}, ${PREPARED_ACTION_TRIM_CHARACTERS_SQL})
    OR ${containsShellControlCharacterSql(valueSql)}
    OR ${normalizedSeparators} = '..'
    OR ${normalizedSeparators} LIKE '../%'
    OR ${normalizedSeparators} LIKE '%/../%'
    OR ${normalizedSeparators} LIKE '%/..'
  )`;
}

const SHELL_RISKS_SQL = sqlList(['destructive', 'external', 'read', 'write']);
const SHELL_RISK_FACETS_SQL = sqlList([
  'command_substitution',
  'detached',
  'dynamic_command_head',
  'environment_change',
  'external_path',
  'filesystem.delete',
  'filesystem.read',
  'filesystem.write',
  'interactive',
  'nested_shell',
  'network',
  'package_install',
  'privilege_escalation',
  'process_launch',
  'redirection',
  'system_configuration',
  'unknown_syntax',
]);
const SHELL_FORBIDDEN_ENVIRONMENT_NAMES_SQL = sqlList(
  AGENT_SHELL_FORBIDDEN_ENVIRONMENT_NAMES,
);

const SHELL_ROOT_JSON_SQL = 'NEW.prepared_action_json';
const SHELL_AI_DESTINATION_JSON_SQL = safeJsonFieldSql(
  SHELL_ROOT_JSON_SQL,
  '$.aiDestination',
  'object',
);
const SHELL_ASSESSMENT_JSON_SQL = safeJsonFieldSql(
  SHELL_ROOT_JSON_SQL,
  '$.assessment',
  'object',
);
const SHELL_ASSESSMENT_FACETS_JSON_SQL = safeJsonFieldSql(
  SHELL_ASSESSMENT_JSON_SQL,
  '$.facets',
  'array',
);
const SHELL_ASSESSMENT_OPERATIONS_JSON_SQL = safeJsonFieldSql(
  SHELL_ASSESSMENT_JSON_SQL,
  '$.operations',
  'array',
);
const SHELL_ASSESSMENT_UNRESOLVED_JSON_SQL = safeJsonFieldSql(
  SHELL_ASSESSMENT_JSON_SQL,
  '$.unresolved',
  'array',
);
const SHELL_CWD_JSON_SQL = safeJsonFieldSql(SHELL_ROOT_JSON_SQL, '$.cwd', 'object');
const SHELL_DATA_SCOPE_JSON_SQL = safeJsonFieldSql(
  SHELL_ROOT_JSON_SQL,
  '$.dataScope',
  'object',
);
const SHELL_STAGED_INPUTS_JSON_SQL = safeJsonFieldSql(
  SHELL_DATA_SCOPE_JSON_SQL,
  '$.stagedInputs',
  'array',
);
const SHELL_ENVIRONMENT_JSON_SQL = safeJsonFieldSql(
  SHELL_ROOT_JSON_SQL,
  '$.environment',
  'array',
);
const SHELL_PROVIDER_JSON_SQL = safeJsonFieldSql(
  SHELL_ROOT_JSON_SQL,
  '$.provider',
  'object',
);
const SHELL_OPERATION_JSON_SQL = "CASE WHEN operation.type = 'object' THEN operation.value ELSE '{}' END";
const SHELL_OPERATION_ARGV_JSON_SQL = safeJsonFieldSql(
  SHELL_OPERATION_JSON_SQL,
  '$.argvPrefix',
  'array',
);
const SHELL_OPERATION_EFFECTS_JSON_SQL = safeJsonFieldSql(
  SHELL_OPERATION_JSON_SQL,
  '$.effects',
  'array',
);
const SHELL_STAGED_INPUT_JSON_SQL =
  "CASE WHEN staged_input.type = 'object' THEN staged_input.value ELSE '{}' END";
const SHELL_ENVIRONMENT_ENTRY_JSON_SQL =
  "CASE WHEN environment_entry.type = 'object' THEN environment_entry.value ELSE '{}' END";
const SHELL_LEFT_STAGED_INPUT_JSON_SQL =
  "CASE WHEN left_staged.type = 'object' THEN left_staged.value ELSE '{}' END";
const SHELL_RIGHT_STAGED_INPUT_JSON_SQL =
  "CASE WHEN right_staged.type = 'object' THEN right_staged.value ELSE '{}' END";
const SHELL_LEFT_ENVIRONMENT_ENTRY_JSON_SQL =
  "CASE WHEN left_environment.type = 'object' THEN left_environment.value ELSE '{}' END";
const SHELL_RIGHT_ENVIRONMENT_ENTRY_JSON_SQL =
  "CASE WHEN right_environment.type = 'object' THEN right_environment.value ELSE '{}' END";
const SHELL_PREPARED_ACTION_INVALID_SQL = `
  ${strictJsonObjectInvalidSql(SHELL_ROOT_JSON_SQL, [
    'aiDestination',
    'assessment',
    'command',
    'commandHash',
    'cwd',
    'dataScope',
    'environment',
    'kind',
    'provider',
    'timeoutMs',
    'version',
  ])}
  OR COALESCE(json_type(${SHELL_ROOT_JSON_SQL}, '$.command'), '') <> 'text'
  OR length(CAST(json_extract(${SHELL_ROOT_JSON_SQL}, '$.command') AS BLOB))
    > ${AGENT_SHELL_MAX_COMMAND_BYTES}
  OR instr(
    CAST(json_extract(${SHELL_ROOT_JSON_SQL}, '$.command') AS BLOB),
    X'00'
  ) > 0
  OR trim(
    json_extract(${SHELL_ROOT_JSON_SQL}, '$.command'),
    ${PREPARED_ACTION_TRIM_CHARACTERS_SQL}
  ) = ''
  OR COALESCE(json_type(${SHELL_ROOT_JSON_SQL}, '$.commandHash'), '') <> 'text'
  OR ${invalidShellSha256Sql(`json_extract(${SHELL_ROOT_JSON_SQL}, '$.commandHash')`)}
  OR COALESCE(json_type(${SHELL_ROOT_JSON_SQL}, '$.timeoutMs'), '') <> 'integer'
  OR CAST(json_extract(${SHELL_ROOT_JSON_SQL}, '$.timeoutMs') AS INTEGER) <= 0
  OR CAST(json_extract(${SHELL_ROOT_JSON_SQL}, '$.timeoutMs') AS INTEGER)
    > ${AGENT_SHELL_MAX_TIMEOUT_MS}

  OR COALESCE(json_type(${SHELL_ROOT_JSON_SQL}, '$.aiDestination'), '') <> 'object'
  OR ${strictJsonObjectInvalidSql(SHELL_AI_DESTINATION_JSON_SQL, [
    'identityHash',
    'profileLabel',
    'providerType',
  ])}
  OR COALESCE(json_type(${SHELL_AI_DESTINATION_JSON_SQL}, '$.identityHash'), '') <> 'text'
  OR ${invalidShellVersionedIdentitySql(
    `json_extract(${SHELL_AI_DESTINATION_JSON_SQL}, '$.identityHash')`,
  )}
  OR COALESCE(json_type(${SHELL_AI_DESTINATION_JSON_SQL}, '$.profileLabel'), '') <> 'text'
  OR ${invalidCanonicalShellTextSql(
    `json_extract(${SHELL_AI_DESTINATION_JSON_SQL}, '$.profileLabel')`,
    512,
  )}
  OR COALESCE(json_type(${SHELL_AI_DESTINATION_JSON_SQL}, '$.providerType'), '') <> 'text'
  OR ${invalidCanonicalShellTextSql(
    `json_extract(${SHELL_AI_DESTINATION_JSON_SQL}, '$.providerType')`,
    128,
  )}

  OR COALESCE(json_type(${SHELL_ROOT_JSON_SQL}, '$.assessment'), '') <> 'object'
  OR ${strictJsonObjectInvalidSql(SHELL_ASSESSMENT_JSON_SQL, [
    'facets',
    'operations',
    'persistentRuleEligible',
    'risk',
    'unresolved',
  ])}
  OR COALESCE(json_type(${SHELL_ASSESSMENT_JSON_SQL}, '$.facets'), '') <> 'array'
  OR (SELECT COUNT(*) FROM json_each(${SHELL_ASSESSMENT_FACETS_JSON_SQL})) > 32
  OR EXISTS (
    SELECT 1
    FROM json_each(${SHELL_ASSESSMENT_FACETS_JSON_SQL}) AS facet
    WHERE facet.type <> 'text'
      OR facet.value NOT IN (${SHELL_RISK_FACETS_SQL})
  )
  OR EXISTS (
    SELECT 1
    FROM json_each(${SHELL_ASSESSMENT_FACETS_JSON_SQL}) AS facet
    GROUP BY facet.value
    HAVING COUNT(*) > 1
  )
  OR COALESCE(json_type(${SHELL_ASSESSMENT_JSON_SQL}, '$.operations'), '') <> 'array'
  OR (SELECT COUNT(*) FROM json_each(${SHELL_ASSESSMENT_OPERATIONS_JSON_SQL})) > 128
  OR EXISTS (
    SELECT 1
    FROM json_each(${SHELL_ASSESSMENT_OPERATIONS_JSON_SQL}) AS operation
    WHERE operation.type <> 'object'
      OR ${strictJsonObjectInvalidSql(SHELL_OPERATION_JSON_SQL, [
        'argvPrefix',
        'effects',
        'executable',
      ])}
      OR COALESCE(json_type(${SHELL_OPERATION_JSON_SQL}, '$.argvPrefix'), '') <> 'array'
      OR (SELECT COUNT(*) FROM json_each(${SHELL_OPERATION_ARGV_JSON_SQL})) > 32
      OR EXISTS (
        SELECT 1
        FROM json_each(${SHELL_OPERATION_ARGV_JSON_SQL}) AS argument
        WHERE argument.type <> 'text'
          OR ${invalidCanonicalShellTextSql('argument.value', 1_024)}
      )
      OR COALESCE(json_type(${SHELL_OPERATION_JSON_SQL}, '$.effects'), '') <> 'array'
      OR (SELECT COUNT(*) FROM json_each(${SHELL_OPERATION_EFFECTS_JSON_SQL})) > 32
      OR EXISTS (
        SELECT 1
        FROM json_each(${SHELL_OPERATION_EFFECTS_JSON_SQL}) AS effect
        WHERE effect.type <> 'text'
          OR effect.value NOT IN (${SHELL_RISK_FACETS_SQL})
      )
      OR EXISTS (
        SELECT 1
        FROM json_each(${SHELL_OPERATION_EFFECTS_JSON_SQL}) AS effect
        GROUP BY effect.value
        HAVING COUNT(*) > 1
      )
      OR COALESCE(json_type(${SHELL_OPERATION_JSON_SQL}, '$.executable'), '') <> 'text'
      OR ${invalidCanonicalShellTextSql(
        `json_extract(${SHELL_OPERATION_JSON_SQL}, '$.executable')`,
        1_024,
      )}
  )
  OR COALESCE(
    json_type(${SHELL_ASSESSMENT_JSON_SQL}, '$.persistentRuleEligible'),
    ''
  ) NOT IN ('true', 'false')
  OR COALESCE(json_type(${SHELL_ASSESSMENT_JSON_SQL}, '$.risk'), '') <> 'text'
  OR json_extract(${SHELL_ASSESSMENT_JSON_SQL}, '$.risk') NOT IN (${SHELL_RISKS_SQL})
  OR COALESCE(json_type(${SHELL_ASSESSMENT_JSON_SQL}, '$.unresolved'), '') <> 'array'
  OR (SELECT COUNT(*) FROM json_each(${SHELL_ASSESSMENT_UNRESOLVED_JSON_SQL})) > 64
  OR EXISTS (
    SELECT 1
    FROM json_each(${SHELL_ASSESSMENT_UNRESOLVED_JSON_SQL}) AS unresolved
    WHERE unresolved.type <> 'text'
      OR ${invalidCanonicalShellTextSql('unresolved.value', 512)}
  )

  OR COALESCE(json_type(${SHELL_ROOT_JSON_SQL}, '$.cwd'), '') <> 'object'
  OR ${strictJsonObjectInvalidSql(SHELL_CWD_JSON_SQL, ['kind', 'path'])}
  OR COALESCE(json_type(${SHELL_CWD_JSON_SQL}, '$.kind'), '') <> 'text'
  OR json_extract(${SHELL_CWD_JSON_SQL}, '$.kind') NOT IN ('run-workspace', 'host')
  OR COALESCE(json_type(${SHELL_CWD_JSON_SQL}, '$.path'), '') <> 'text'
  OR (
    json_extract(${SHELL_CWD_JSON_SQL}, '$.kind') = 'run-workspace'
    AND ${invalidShellLogicalPathSql(`json_extract(${SHELL_CWD_JSON_SQL}, '$.path')`)}
  )
  OR (
    json_extract(${SHELL_CWD_JSON_SQL}, '$.kind') = 'host'
    AND ${invalidShellHostPathSql(`json_extract(${SHELL_CWD_JSON_SQL}, '$.path')`)}
  )

  OR COALESCE(json_type(${SHELL_ROOT_JSON_SQL}, '$.dataScope'), '') <> 'object'
  OR ${strictJsonObjectInvalidSql(SHELL_DATA_SCOPE_JSON_SQL, [
    'stagedInputs',
    'unresolvedWorkspaceRead',
  ])}
  OR COALESCE(json_type(${SHELL_DATA_SCOPE_JSON_SQL}, '$.stagedInputs'), '') <> 'array'
  OR (SELECT COUNT(*) FROM json_each(${SHELL_STAGED_INPUTS_JSON_SQL})) > 256
  OR EXISTS (
    SELECT 1
    FROM json_each(${SHELL_STAGED_INPUTS_JSON_SQL}) AS staged_input
    WHERE staged_input.type <> 'object'
      OR ${strictJsonObjectInvalidSql(SHELL_STAGED_INPUT_JSON_SQL, [
        'contentHash',
        'displayName',
        'logicalPath',
        'sourceKind',
      ])}
      OR COALESCE(json_type(${SHELL_STAGED_INPUT_JSON_SQL}, '$.contentHash'), '') <> 'text'
      OR ${invalidShellSha256Sql(
        `json_extract(${SHELL_STAGED_INPUT_JSON_SQL}, '$.contentHash')`,
      )}
      OR COALESCE(json_type(${SHELL_STAGED_INPUT_JSON_SQL}, '$.displayName'), '') <> 'text'
      OR ${invalidCanonicalShellTextSql(
        `json_extract(${SHELL_STAGED_INPUT_JSON_SQL}, '$.displayName')`,
        1_024,
      )}
      OR COALESCE(json_type(${SHELL_STAGED_INPUT_JSON_SQL}, '$.logicalPath'), '') <> 'text'
      OR ${invalidShellLogicalPathSql(
        `json_extract(${SHELL_STAGED_INPUT_JSON_SQL}, '$.logicalPath')`,
      )}
      OR COALESCE(json_type(${SHELL_STAGED_INPUT_JSON_SQL}, '$.sourceKind'), '') <> 'text'
      OR json_extract(${SHELL_STAGED_INPUT_JSON_SQL}, '$.sourceKind')
        NOT IN ('library', 'local-picker')
  )
  OR EXISTS (
    SELECT 1
    FROM json_each(${SHELL_STAGED_INPUTS_JSON_SQL}) AS left_staged
    JOIN json_each(${SHELL_STAGED_INPUTS_JSON_SQL}) AS right_staged
      ON CAST(left_staged.key AS INTEGER) < CAST(right_staged.key AS INTEGER)
    WHERE json_extract(${SHELL_LEFT_STAGED_INPUT_JSON_SQL}, '$.logicalPath')
      = json_extract(${SHELL_RIGHT_STAGED_INPUT_JSON_SQL}, '$.logicalPath')
  )
  OR COALESCE(
    json_type(${SHELL_DATA_SCOPE_JSON_SQL}, '$.unresolvedWorkspaceRead'),
    ''
  ) NOT IN ('true', 'false')

  OR COALESCE(json_type(${SHELL_ROOT_JSON_SQL}, '$.environment'), '') <> 'array'
  OR (SELECT COUNT(*) FROM json_each(${SHELL_ENVIRONMENT_JSON_SQL}))
    > ${AGENT_SHELL_MAX_ENVIRONMENT_ENTRIES}
  OR EXISTS (
    SELECT 1
    FROM json_each(${SHELL_ENVIRONMENT_JSON_SQL}) AS environment_entry
    WHERE environment_entry.type <> 'object'
      OR ${strictJsonObjectInvalidSql(SHELL_ENVIRONMENT_ENTRY_JSON_SQL, ['name', 'value'])}
      OR COALESCE(json_type(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name'), '') <> 'text'
      OR length(json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name')) = 0
      OR length(json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name')) > 64
      OR substr(json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name'), 1, 1)
        NOT GLOB '[A-Za-z_]'
      OR json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name')
        GLOB '*[^A-Za-z0-9_]*'
      OR upper(json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name'))
        IN (${SHELL_FORBIDDEN_ENVIRONMENT_NAMES_SQL})
      OR ${AGENT_SHELL_FORBIDDEN_ENVIRONMENT_PREFIXES.map(prefix => `substr(
        upper(json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name')),
        1,
        ${prefix.length}
      ) = ${sqlText(prefix)}`).join('\n      OR ')}
      OR ${AGENT_SHELL_SENSITIVE_ENVIRONMENT_NAME_PARTS.map(part => `instr(
        upper(json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name')),
        ${sqlText(part)}
      ) > 0`).join('\n      OR ')}
      OR COALESCE(json_type(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.value'), '') <> 'text'
      OR length(CAST(
        json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.value') AS BLOB
      )) > 2048
      OR instr(
        CAST(json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.value') AS BLOB),
        X'00'
      ) > 0
  )
  OR EXISTS (
    SELECT 1
    FROM json_each(${SHELL_ENVIRONMENT_JSON_SQL}) AS left_environment
    JOIN json_each(${SHELL_ENVIRONMENT_JSON_SQL}) AS right_environment
      ON CAST(left_environment.key AS INTEGER) < CAST(right_environment.key AS INTEGER)
    WHERE upper(json_extract(${SHELL_LEFT_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name'))
      = upper(json_extract(${SHELL_RIGHT_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name'))
  )
  OR COALESCE((
    SELECT SUM(
      length(CAST(json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.name') AS BLOB))
      + length(CAST(json_extract(${SHELL_ENVIRONMENT_ENTRY_JSON_SQL}, '$.value') AS BLOB))
    )
    FROM json_each(${SHELL_ENVIRONMENT_JSON_SQL}) AS environment_entry
  ), 0) > ${AGENT_SHELL_MAX_ENVIRONMENT_BYTES}

  OR COALESCE(json_type(${SHELL_ROOT_JSON_SQL}, '$.provider'), '') <> 'object'
  OR ${strictJsonObjectInvalidSql(SHELL_PROVIDER_JSON_SQL, ['dialect', 'id', 'version'])}
  OR COALESCE(json_type(${SHELL_PROVIDER_JSON_SQL}, '$.dialect'), '') <> 'text'
  OR json_extract(${SHELL_PROVIDER_JSON_SQL}, '$.dialect')
    NOT IN ('bash', 'powershell', 'zsh')
  OR COALESCE(json_type(${SHELL_PROVIDER_JSON_SQL}, '$.id'), '') <> 'text'
  OR ${invalidShellIdentifierSql(`json_extract(${SHELL_PROVIDER_JSON_SQL}, '$.id')`)}
  OR COALESCE(json_type(${SHELL_PROVIDER_JSON_SQL}, '$.version'), '') <> 'text'
  OR ${invalidCanonicalShellTextSql(
    `json_extract(${SHELL_PROVIDER_JSON_SQL}, '$.version')`,
    128,
  )}
`;
const TOOL_APPROVAL_COLUMNS = [
  ['permission_behavior', "TEXT NOT NULL DEFAULT 'allow'"],
  ['approval_id', 'TEXT'],
  ['approval_input_hash', 'TEXT'],
  ['approval_preview_json', 'TEXT'],
  ['approval_status', 'TEXT'],
  ['approval_decided_at', 'TEXT'],
] as const;

const TOOL_PROGRESS_COLUMNS = [
  ['progress_json', 'TEXT'],
  ['progress_updated_at', 'TEXT'],
] as const;

const TOOL_INTERACTION_COLUMNS = [
  ['interaction_id', 'TEXT'],
  ['interaction_request_json', 'TEXT'],
  ['interaction_status', 'TEXT'],
  ['interaction_response_json', 'TEXT'],
  ['interaction_decided_at', 'TEXT'],
] as const;

const TOOL_PREPARATION_COLUMNS = [
  ['prepared_action_id', 'TEXT'],
  ['prepared_action_json', 'TEXT'],
  ['prepared_snapshot_hash', 'TEXT'],
] as const;

const TOOL_RUNTIME_COLUMNS = [
  ['tool_kind', "TEXT NOT NULL DEFAULT 'business'"],
  ['plugin_source_json', 'TEXT'],
  ['ordinal', 'INTEGER NOT NULL DEFAULT 0'],
  ['plan_step_id', 'TEXT'],
  ['revision', 'INTEGER NOT NULL DEFAULT 1'],
] as const;

const RUN_RUNTIME_COLUMNS = [
  ['requested_fast_mode', 'INTEGER'],
  ['fast_mode', 'INTEGER'],
  ['requested_reasoning_effort', 'TEXT'],
  ['library_access_json', 'TEXT'],
  ['resumes_run_id', 'TEXT'],
  ['attachments_json', 'TEXT'],
  ['context_usage_json', 'TEXT'],
  ['capability_identity', "TEXT NOT NULL DEFAULT 'legacy'"],
  ['plan_json', 'TEXT'],
  ['revision', 'INTEGER NOT NULL DEFAULT 1'],
  ['skill_catalog_revision', 'INTEGER NOT NULL DEFAULT 0'],
  ['tool_catalog_revision', 'INTEGER NOT NULL DEFAULT 0'],
] as const;

const MESSAGE_ASSISTANT_COLUMNS = [
  ['assistant_phase', 'TEXT'],
  ['assistant_status', 'TEXT'],
  ['assistant_turn_ordinal', 'INTEGER'],
  ['revision', 'INTEGER NOT NULL DEFAULT 1'],
  ['updated_at', 'TEXT'],
  ['finished_at', 'TEXT'],
] as const;

const CONTEXT_CHECKPOINT_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS agent_context_checkpoints (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
    base_checkpoint_id TEXT REFERENCES agent_context_checkpoints(id) ON DELETE CASCADE,
    through_message_id TEXT NOT NULL REFERENCES agent_messages(id) ON DELETE CASCADE,
    through_sequence INTEGER NOT NULL CHECK (through_sequence > 0),
    status TEXT NOT NULL CHECK (
      status IN ('started', 'completed', 'failed', 'interrupted')
    ),
    summary_json TEXT,
    profile_id TEXT NOT NULL,
    model TEXT NOT NULL,
    created_at TEXT NOT NULL,
    finished_at TEXT,
    CHECK (
      (status = 'started' AND summary_json IS NULL AND finished_at IS NULL)
      OR (
        status = 'completed'
        AND summary_json IS NOT NULL
        AND finished_at IS NOT NULL
        AND json_valid(summary_json) = 1
        AND json_type(summary_json) <> 'null'
        AND NOT (
          json_type(summary_json) = 'text'
          AND trim(json_extract(summary_json, '$')) = ''
        )
        AND length(CAST(summary_json AS BLOB)) <= ${MAX_CONTEXT_CHECKPOINT_SUMMARY_BYTES}
      )
      OR (
        status IN ('failed', 'interrupted')
        AND summary_json IS NULL
        AND finished_at IS NOT NULL
      )
    )
  );
`;

interface SessionRow {
  group_id: string | null;
  permission_mode: 'ask' | 'group' | 'full-access';
  archived_at: string | null;
  metadata_revision: number;
  created_at: string;
  id: string;
  last_message_preview: string;
  last_run_status: AgentRunStatus | null;
  library_id: number;
  message_count: number;
  title: string;
  updated_at: string;
}

interface GroupRow {
  id: string; library_id: number; name: string; directories_json: string; access: 'read' | 'read-write';
  revision: number; policy_revision: number; session_count: number; created_at: string; updated_at: string;
}

function toGroup(row: GroupRow): AgentSessionGroup {
  const value = normalizeAgentSessionGroupInput({ id: row.id, revision: row.revision, name: row.name,
    directories: JSON.parse(row.directories_json), access: row.access });
  return { id: row.id, libraryId: row.library_id, name: value.name, directories: value.directories, access: value.access,
    revision: row.revision, policyRevision: row.policy_revision, sessionCount: Number(row.session_count || 0),
    createdAt: row.created_at, updatedAt: row.updated_at };
}

interface MessageRow {
  attachments_json?: string | null;
  assistant_phase: AgentAssistantItemSnapshot['assistantItem']['phase'] | null;
  assistant_status: AgentAssistantItemSnapshot['assistantItem']['status'] | null;
  assistant_turn_ordinal: number | null;
  content: string;
  created_at: string;
  finished_at: string | null;
  id: string;
  revision: number;
  role: AgentMessage['role'];
  run_id: string | null;
  session_id: string;
  tool_call_id: string | null;
  tool_name: string | null;
  updated_at: string;
}

interface RunRow {
  library_access_json: string | null;
  resumes_run_id: string | null;
  context_usage_json: string | null;
  capability_identity: string;
  created_at: string;
  current_step: string | null;
  error: string | null;
  finished_at: string | null;
  id: string;
  model: string;
  plan_json: string | null;
  profile_id: string;
  reasoning_effort: AgentReasoningEffort;
  requested_reasoning_effort: AgentReasoningEffort | null;
  requested_fast_mode: number | null;
  fast_mode: number | null;
  revision: number;
  session_id: string;
  skill_catalog_revision: number;
  status: AgentRunStatus;
  tool_catalog_revision: number;
  updated_at: string;
  user_prompt: string;
}

interface ToolActivityRow {
  approval_decided_at: string | null;
  approval_id: string | null;
  approval_preview_json: string | null;
  approval_status: AgentToolApprovalStatus | null;
  call_id: string;
  created_at: string;
  finished_at: string | null;
  id: string;
  input_json: string;
  interaction_decided_at: string | null;
  interaction_id: string | null;
  interaction_request_json: string | null;
  interaction_response_json: string | null;
  interaction_status: AgentInteractionStatus | null;
  ordinal: number;
  permission_behavior: AgentToolActivitySnapshot['permissionBehavior'];
  plan_step_id: string | null;
  plugin_source_json: string | null;
  prepared_action_id: string | null;
  prepared_action_json: string | null;
  prepared_snapshot_hash: string | null;
  progress_json: string | null;
  progress_updated_at: string | null;
  revision: number;
  result_json: string | null;
  run_id: string;
  session_id: string;
  status: AgentToolActivityStatus;
  tool_name: string;
}

interface ContextCheckpointRow {
  base_checkpoint_id: string | null;
  checkpoint_rowid: number;
  created_at: string;
  finished_at: string | null;
  id: string;
  model: string;
  profile_id: string;
  session_id: string;
  status: AgentContextCheckpointStatus;
  summary_json: string | null;
  through_message_id: string;
  through_sequence: number;
}

interface RunStatementResult {
  changes: number;
  lastID: number;
}

export interface CreateAgentSessionInput {
  groupId?: string | null;
  permissionMode?: 'ask' | 'group' | 'full-access';
  appContext: AgentAppContext;
  id: string;
  now: string;
  ownerScope: AgentOwnerScope;
  title: string;
}

export interface CreateAgentRunInput {
  libraryAccess?: AgentLibraryAccessSnapshot;
  resumesRunId?: string;
  attachments?: import('../../../src/shared/agent/agent-attachments').AgentAttachment[];
  capabilityIdentity?: string;
  id: string;
  model: string;
  now: string;
  profileId: string;
  reasoningEffort: AgentReasoningEffort;
  requestedReasoningEffort?: AgentReasoningEffort;
  requestedFastMode?: boolean;
  fastMode?: boolean;
  sessionId: string;
  skillCatalogRevision?: number;
  toolCatalogRevision?: number;
  userPrompt: string;
}

export interface AgentRunUpdate {
  contextUsage?: AgentContextUsageSnapshot;
  currentStep?: string;
  livePhase?: AgentRunSnapshot['livePhase'];
  error?: string;
  finishedAt?: string;
  status: AgentRunStatus;
  updatedAt: string;
}

export interface CreateAgentToolRunInput {
  approvalId?: string;
  approvalInputHash?: string;
  approvalPreview?: AgentActionPreview;
  callId: string;
  id: string;
  input: unknown;
  now: string;
  permissionBehavior: 'allow' | 'ask' | 'deny';
  pluginSource?: AgentPluginToolSource;
  runId: string;
  status: 'preparing' | 'awaiting_approval' | 'running';
  toolKind?: AgentToolKind;
  toolName: string;
}

export interface CompleteAgentToolPreparationInput {
  action: AgentPreparedActionPublic;
  approvalId: string;
  approvalInputHash: string;
  approvalPreview: AgentActionPreview;
  id: string;
  permissionBehavior: 'allow' | 'ask';
  preparedActionId: string;
  snapshotHash: string;
}

export interface ResolveAgentToolApprovalPreparation {
  action: AgentPreparedActionPublic;
  approvalInputHash: string;
  approvalPreview: AgentActionPreview;
  expectedPreparedActionId: string;
  expectedSnapshotHash: string;
  preparedActionId: string;
  snapshotHash: string;
}

export interface ReplacePendingAgentToolApprovalInput {
  action: AgentPreparedActionPublic;
  approvalInputHash: string;
  approvalPreview: AgentActionPreview;
  currentApprovalId: string;
  expectedPreparedActionId: string;
  expectedSnapshotHash: string;
  nextApprovalId: string;
  preparedActionId: string;
  snapshotHash: string;
}

export type AgentContextCheckpointStatus =
  | 'started'
  | 'completed'
  | 'failed'
  | 'interrupted';

export interface AgentContextCheckpoint {
  baseCheckpointId?: string;
  createdAt: string;
  finishedAt?: string;
  id: string;
  model: string;
  profileId: string;
  sessionId: string;
  status: AgentContextCheckpointStatus;
  summary?: unknown;
  throughMessageId: string;
  throughSequence: number;
}

export interface AgentContextCheckpointState {
  consecutiveFailureCount: number;
  latestCompleted?: AgentContextCheckpoint;
}

export interface BeginAgentContextCheckpointInput {
  baseCheckpointId?: string;
  id: string;
  libraryId: number;
  model: string;
  now: string;
  ownerScope: AgentOwnerScope;
  profileId: string;
  sessionId: string;
  throughMessageId: string;
}

export interface StartAgentAssistantItemInput {
  id: string;
  now: string;
  runId: string;
}

interface FinishAgentAssistantItemInput {
  content: string;
  expectedRevision: number;
  id: string;
  now: string;
}

export interface FinishAgentAssistantCommentaryInput
  extends FinishAgentAssistantItemInput {}

export interface FinishAgentRunWithAssistantFinalInput
  extends FinishAgentAssistantItemInput {
  currentStep?: string;
  runId: string;
}

export interface FinishAgentRunWithAssistantFailureInput {
  assistantItem?: Readonly<{
    content: string;
    expectedRevision: number;
    id: string;
  }>;
  currentStep?: string;
  error?: string;
  now: string;
  runId: string;
  status: Extract<AgentAssistantStatus, 'cancelled' | 'failed'>;
}

export interface AgentAssistantRunTerminalResult {
  assistantItem?: AgentAssistantItemSnapshot;
  run: AgentRunSnapshot;
}

export interface ReconcileAgentPluginToolRunInput extends Omit<AgentPluginOperationReconcileRequest, 'credentials'> {
  operationId: string;
  result: AgentToolResult;
  checkedAt: string;
}

export interface AgentSessionStore {
  reconcilePluginToolRun: (input: ReconcileAgentPluginToolRunInput) => Promise<AgentToolActivitySnapshot>;
  listGroups: (owner: AgentOwnerScope, libraryId: number) => Promise<AgentSessionDirectorySummary>;
  getGroup: (owner: AgentOwnerScope, libraryId: number, id: string) => Promise<AgentSessionGroup | null>;
  saveGroup: (owner: AgentOwnerScope, libraryId: number, input: AgentSessionGroupInput, now: string) => Promise<AgentSessionGroup>;
  deleteGroup: (owner: AgentOwnerScope, libraryId: number, id: string, revision: number) => Promise<boolean>;
  organizeSession: (id: string, owner: AgentOwnerScope, libraryId: number, input: AgentSessionOrganizationInput, now: string) => Promise<AgentSessionSummary>;
  archiveSession: (id: string, owner: AgentOwnerScope, libraryId: number, archived: boolean, revision: number, now: string) => Promise<AgentSessionSummary>;
  appendMessage: (message: AgentNonAssistantMessage) => Promise<void>;
  beginContextCheckpoint: (
    input: BeginAgentContextCheckpointInput,
  ) => Promise<AgentContextCheckpoint>;
  close: () => Promise<void>;
  completeContextCheckpoint: (
    id: string,
    summary: unknown,
    now: string,
  ) => Promise<AgentContextCheckpoint>;
  completeToolRun: (
    id: string,
    result: AgentToolResult,
    now: string,
    status?: Extract<AgentToolActivityStatus, 'cancelled' | 'completed' | 'failed'>,
  ) => Promise<AgentToolActivitySnapshot>;
  completeToolPreparation: (
    input: CompleteAgentToolPreparationInput,
  ) => Promise<AgentToolActivitySnapshot>;
  createRun: (input: CreateAgentRunInput) => Promise<AgentRunSnapshot>;
  createSession: (input: CreateAgentSessionInput) => Promise<AgentSessionSnapshot>;
  createToolInteraction: (
    id: string,
    interactionId: string,
    request: AgentInteractionRequest,
  ) => Promise<AgentToolActivitySnapshot>;
  createToolRun: (input: CreateAgentToolRunInput) => Promise<AgentToolActivitySnapshot>;
  deleteSession: (
    sessionId: string,
    ownerScope: AgentOwnerScope,
    libraryId: number,
    archivedOnly?: boolean,
  ) => Promise<boolean>;
  getSession: (
    sessionId: string,
    ownerScope: AgentOwnerScope,
    libraryId: number,
    includeArchived?: boolean,
  ) => Promise<AgentSessionSnapshot | null>;
  failContextCheckpoint: (
    id: string,
    now: string,
    status?: Extract<AgentContextCheckpointStatus, 'failed' | 'interrupted'>,
  ) => Promise<AgentContextCheckpoint>;
  finishAssistantCommentary: (
    input: FinishAgentAssistantCommentaryInput,
  ) => Promise<AgentAssistantItemSnapshot>;
  finishRunWithAssistantFailure: (
    input: FinishAgentRunWithAssistantFailureInput,
  ) => Promise<AgentAssistantRunTerminalResult>;
  finishRunWithAssistantFinal: (
    input: FinishAgentRunWithAssistantFinalInput,
  ) => Promise<AgentAssistantRunTerminalResult>;
  listSessions: (
    ownerScope: AgentOwnerScope,
    libraryId: number,
    query?: string,
    cursor?: AgentSessionCursor,
    filter?: AgentSessionListFilter,
  ) => Promise<AgentSessionPage>;
  renameSession: (
    sessionId: string,
    ownerScope: AgentOwnerScope,
    libraryId: number,
    title: string,
    now: string,
  ) => Promise<AgentSessionSummary>;
  setGeneratedSessionTitle: (input: {
    sessionId: string;
    runId: string;
    ownerScope: AgentOwnerScope;
    libraryId: number;
    expectedTitle: string;
    expectedUpdatedAt: string;
    title: string;
  }) => Promise<boolean>;
  readContextCheckpointState: (
    sessionId: string,
    ownerScope: AgentOwnerScope,
    libraryId: number,
  ) => Promise<AgentContextCheckpointState | null>;
  replacePendingToolApproval: (
    input: ReplacePendingAgentToolApprovalInput,
  ) => Promise<AgentToolActivitySnapshot>;
  setRunPlan: (runId: string, plan: AgentRunPlanSnapshot) => Promise<AgentRunSnapshot>;
  startAssistantItem: (
    input: StartAgentAssistantItemInput,
  ) => Promise<AgentAssistantItemSnapshot>;
  resolveToolApproval: (
    approvalId: string,
    resolution: 'approved' | 'denied' | 'expired' | 'cancelled',
    now: string,
    preparation?: ResolveAgentToolApprovalPreparation,
  ) => Promise<AgentToolActivitySnapshot>;
  resolveToolInteraction: (
    interactionId: string,
    resolution: Extract<AgentInteractionStatus, 'submitted' | 'expired' | 'cancelled'>,
    response: AgentInteractionResponse | undefined,
    now: string,
  ) => Promise<AgentToolActivitySnapshot>;
  updateToolRunProgress: (
    id: string,
    progress: AgentToolProgress,
    now: string,
  ) => Promise<AgentToolActivitySnapshot>;
  updateRun: (runId: string, update: AgentRunUpdate) => Promise<AgentRunSnapshot>;
  updateSessionContext: (
    sessionId: string,
    ownerScope: AgentOwnerScope,
    libraryId: number,
    appContext: AgentAppContext,
    now: string,
  ) => Promise<void>;
}

function openDatabase(databasePath: string): Promise<sqlite3.Database> {
  return new Promise((resolve, reject) => {
    const database = new sqlite3.Database(
      databasePath,
      sqlite3.OPEN_CREATE | sqlite3.OPEN_READWRITE,
      error => error ? reject(error) : resolve(database),
    );
  });
}

function exec(database: sqlite3.Database, sql: string): Promise<void> {
  return new Promise((resolve, reject) => {
    database.exec(sql, error => error ? reject(error) : resolve());
  });
}

function run(
  database: sqlite3.Database,
  sql: string,
  parameters: unknown[] = [],
): Promise<RunStatementResult> {
  return new Promise((resolve, reject) => {
    database.run(sql, parameters, function onRun(error) {
      if (error) reject(error);
      else resolve({ changes: this.changes, lastID: this.lastID });
    });
  });
}

function get<T>(
  database: sqlite3.Database,
  sql: string,
  parameters: unknown[] = [],
): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    database.get<T>(sql, parameters, (error, row) => error ? reject(error) : resolve(row));
  });
}

function all<T>(
  database: sqlite3.Database,
  sql: string,
  parameters: unknown[] = [],
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    database.all<T>(sql, parameters, (error, rows) => error ? reject(error) : resolve(rows));
  });
}

function close(database: sqlite3.Database): Promise<void> {
  return new Promise((resolve, reject) => {
    database.close(error => error ? reject(error) : resolve());
  });
}

function normalizeLibraryId(value: unknown): number {
  const libraryId = Number(value);
  if (!Number.isFinite(libraryId) || libraryId <= 0) {
    throw new Error('Agent 会话缺少有效的资料库');
  }
  return libraryId;
}

function normalizeRunCapabilityIdentity(value: unknown): string {
  const identity = String(value || 'legacy').trim();
  if (identity === 'legacy' || /^v[1-9][0-9]*:[a-f0-9]{64}$/u.test(identity)) {
    return identity;
  }
  throw new Error('Agent Run capability identity 无效');
}

function normalizeCatalogRevision(value: unknown): number {
  const revision = Number(value || 0);
  if (!Number.isInteger(revision) || revision < 0) {
    throw new Error('Agent Run catalog revision 无效');
  }
  return revision;
}

function normalizeSessionTitle(value: unknown): string {
  const title = String(value || '').replace(/\s+/g, ' ').trim();
  if (!title) throw new Error('Agent 会话标题不能为空');
  return title.slice(0, MAX_SESSION_TITLE_LENGTH);
}

function normalizeSessionCursor(value: AgentSessionCursor | undefined): AgentSessionCursor | null {
  if (!value) return null;
  const id = String(value.id || '').trim();
  const updatedAt = String(value.updatedAt || '').trim();
  if (!id || id.length > 200 || !updatedAt || updatedAt.length > 100) {
    throw new Error('Agent 会话分页游标无效');
  }
  return { id, updatedAt };
}

function normalizeContextCheckpointText(
  value: unknown,
  fieldName: string,
  maxLength: number,
): string {
  const normalized = String(value || '').trim();
  if (!normalized || normalized.length > maxLength) {
    throw new Error(`Agent 上下文 checkpoint ${fieldName}无效`);
  }
  return normalized;
}

function normalizeAssistantItemId(value: unknown): string {
  const id = String(value || '').trim();
  if (!id || id.length > MAX_ASSISTANT_ITEM_ID_LENGTH) {
    throw new Error('Agent assistant item ID 无效');
  }
  return id;
}

function normalizeAssistantItemRevision(value: unknown): number {
  const revision = Number(value);
  if (!Number.isSafeInteger(revision) || revision <= 0) {
    throw new Error('Agent assistant item revision 无效');
  }
  return revision;
}

function normalizeAssistantItemTime(value: unknown): string {
  const time = String(value || '').trim();
  if (!time || time.length > 100) {
    throw new Error('Agent assistant item 时间无效');
  }
  return time;
}

function serializeContextCheckpointSummary(summary: unknown): string {
  if (summary === null || summary === undefined) {
    throw new Error('Agent 上下文 checkpoint 摘要不能为空');
  }
  let serialized: string | undefined;
  try {
    serialized = typeof summary === 'string' ? summary : JSON.stringify(summary);
  } catch {
    throw new Error('Agent 上下文 checkpoint 摘要无法序列化');
  }
  if (!serialized || serialized === 'null') {
    throw new Error('Agent 上下文 checkpoint 摘要不能为空');
  }
  if (!serialized.trim()) {
    throw new Error('Agent 上下文 checkpoint 摘要不能为空');
  }
  let normalized: string;
  try {
    normalized = serializeAgentConversationSummary(parseAgentConversationSummary(serialized));
  } catch (error) {
    throw new Error(`Agent 上下文 checkpoint 摘要不符合 V1 契约：${String(error)}`);
  }
  if (Buffer.byteLength(normalized, 'utf8') > MAX_CONTEXT_CHECKPOINT_SUMMARY_BYTES) {
    throw new Error('Agent 上下文 checkpoint 摘要过长');
  }
  return normalized;
}

function isTerminalRunStatus(status: AgentRunStatus): boolean {
  return status === 'completed'
    || status === 'failed'
    || status === 'cancelled'
    || status === 'interrupted';
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, character => `\\${character}`);
}

function toSessionSummary(row: SessionRow): AgentSessionSummary {
  return {
    groupId: row.group_id || null,
    permissionMode: normalizeAgentSessionPermissionMode(row.permission_mode || 'ask'),
    revision: Number(row.metadata_revision || 1),
    ...(row.archived_at ? { archivedAt: row.archived_at } : {}),
    createdAt: row.created_at,
    id: row.id,
    lastMessagePreview: row.last_message_preview,
    ...(row.last_run_status ? { lastRunStatus: row.last_run_status } : {}),
    libraryId: Number(row.library_id),
    messageCount: Number(row.message_count),
    title: row.title,
    updatedAt: row.updated_at,
  };
}

function toMessage(row: MessageRow): AgentMessage {
  const base = {
    ...(row.role === 'user' && row.attachments_json ? { attachments: JSON.parse(row.attachments_json) as import('../../../src/shared/agent/agent-attachments').AgentAttachment[] } : {}),
    content: row.content,
    createdAt: row.created_at,
    id: row.id,
    ...(row.run_id ? { runId: row.run_id } : {}),
    sessionId: row.session_id,
    ...(row.tool_call_id ? { toolCallId: row.tool_call_id } : {}),
    ...(row.tool_name ? { toolName: row.tool_name } : {}),
  };
  const assistantFields = [
    row.assistant_phase,
    row.assistant_status,
    row.assistant_turn_ordinal,
  ];
  const hasAssistantState = assistantFields.some(value => value !== null);
  if (!hasAssistantState) {
    if (row.role === 'assistant') {
      throw new Error(`Agent assistant item ${row.id} 缺少结构化状态`);
    }
    return { ...base, role: row.role } as AgentMessage;
  }
  if (
    row.role !== 'assistant'
    || !row.run_id
    || row.assistant_phase === null
    || row.assistant_status === null
    || row.assistant_turn_ordinal === null
  ) {
    throw new Error(`Agent assistant item ${row.id} 状态不完整`);
  }
  return {
    ...base,
    assistantItem: {
      ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
      phase: row.assistant_phase,
      revision: Number(row.revision),
      status: row.assistant_status,
      turnOrdinal: Number(row.assistant_turn_ordinal),
      updatedAt: row.updated_at,
    },
    role: 'assistant',
    runId: row.run_id,
  };
}

function toRunSnapshot(row: RunRow): AgentRunSnapshot {
  const plan = parseStoredAgentRunPlan(row.plan_json);
  const contextUsage = row.context_usage_json ? normalizeAgentContextUsage(parseStoredJson(row.context_usage_json, null)) : undefined;
  return {
    ...(row.library_access_json ? { libraryAccess: JSON.parse(row.library_access_json) as AgentLibraryAccessSnapshot } : {}),
    ...(row.resumes_run_id ? { resumesRunId: row.resumes_run_id } : {}),
    ...(contextUsage ? { contextUsage } : {}),
    capabilityIdentity: row.capability_identity,
    createdAt: row.created_at,
    ...(row.current_step ? { currentStep: row.current_step } : {}),
    ...(row.error ? { error: row.error } : {}),
    ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
    id: row.id,
    model: row.model,
    ...(plan ? { plan } : {}),
    profileId: row.profile_id,
    reasoningEffort: row.reasoning_effort,
    ...(isAIServiceReasoningEffort(row.requested_reasoning_effort) ? { requestedReasoningEffort: row.requested_reasoning_effort } : {}),
    ...(row.requested_fast_mode === 0 || row.requested_fast_mode === 1 ? { requestedFastMode: row.requested_fast_mode === 1 } : {}),
    ...(row.fast_mode === 0 || row.fast_mode === 1 ? { fastMode: row.fast_mode === 1 } : {}),
    revision: Number(row.revision),
    sessionId: row.session_id,
    skillCatalogRevision: Number(row.skill_catalog_revision),
    status: row.status,
    toolCatalogRevision: Number(row.tool_catalog_revision),
    updatedAt: row.updated_at,
    userPrompt: row.user_prompt,
  };
}

function parseStoredJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function restoreToolInteraction(
  row: ToolActivityRow,
): AgentToolActivitySnapshot['interaction'] | undefined {
  if (!row.interaction_id || !row.interaction_request_json || !row.interaction_status) {
    return undefined;
  }
  if (![
    'pending',
    'submitted',
    'expired',
    'cancelled',
    'interrupted',
  ].includes(row.interaction_status)) return undefined;
  try {
    const request = normalizeAgentInteractionRequest(JSON.parse(row.interaction_request_json));
    const response = row.interaction_response_json
      ? normalizeAgentInteractionResponse(request, JSON.parse(row.interaction_response_json))
      : undefined;
    if ((row.interaction_status === 'submitted') !== Boolean(response)) return undefined;
    return {
      ...(row.interaction_decided_at ? { decidedAt: row.interaction_decided_at } : {}),
      interactionId: row.interaction_id,
      request,
      ...(response ? { response } : {}),
      status: row.interaction_status,
    };
  } catch {
    return undefined;
  }
}

function restoreToolPreparation(
  row: ToolActivityRow,
): AgentToolActivitySnapshot['preparation'] | undefined {
  if (!row.prepared_action_id || !row.prepared_action_json || !row.prepared_snapshot_hash) {
    return undefined;
  }
  if (!/^[a-f0-9]{64}$/u.test(row.prepared_snapshot_hash)) return undefined;
  try {
    return {
      action: normalizeAgentPreparedActionPublicForMain(JSON.parse(row.prepared_action_json)),
      preparedActionId: row.prepared_action_id,
      snapshotHash: row.prepared_snapshot_hash,
    };
  } catch {
    return undefined;
  }
}

function toToolActivity(row: ToolActivityRow): AgentToolActivitySnapshot {
  const interaction = restoreToolInteraction(row);
  const preparation = restoreToolPreparation(row);
  let pluginSource: AgentPluginToolSource | undefined;
  if (row.plugin_source_json && Buffer.byteLength(row.plugin_source_json, 'utf8') <= MAX_PLUGIN_TOOL_SOURCE_BYTES) {
    try {
      pluginSource = normalizeAgentPluginToolSource(JSON.parse(row.plugin_source_json), row.tool_name);
    } catch { /* Malformed historical metadata never becomes trusted renderer provenance. */ }
  }
  return {
    ...(row.approval_id && row.approval_preview_json && row.approval_status
      ? {
          approval: {
            approvalId: row.approval_id,
            ...(row.approval_decided_at ? { decidedAt: row.approval_decided_at } : {}),
            preview: parseStoredJson<AgentActionPreview>(row.approval_preview_json, {
              description: `工具 ${row.tool_name} 正在等待确认`,
              risk: 'write',
              title: '确认操作',
            }),
            status: row.approval_status,
          },
        }
      : {}),
    call: {
      id: row.call_id,
      input: parseStoredJson(row.input_json, {}),
      name: row.tool_name,
    },
    createdAt: row.created_at,
    ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
    id: row.id,
    ...(interaction ? { interaction } : {}),
    ordinal: Number(row.ordinal),
    permissionBehavior: row.permission_behavior,
    ...(row.plan_step_id ? { planStepId: row.plan_step_id } : {}),
    ...(pluginSource ? { pluginSource } : {}),
    ...(preparation ? { preparation } : {}),
    ...(row.progress_json
      ? { progress: parseStoredJson<AgentToolProgress>(row.progress_json, { message: '' }) }
      : {}),
    ...(row.progress_updated_at ? { progressUpdatedAt: row.progress_updated_at } : {}),
    revision: Number(row.revision),
    ...(row.result_json
      ? { result: parseStoredJson<AgentToolResult>(row.result_json, { ok: false }) }
      : {}),
    runId: row.run_id,
    sessionId: row.session_id,
    status: row.status,
  };
}

function toContextCheckpoint(row: ContextCheckpointRow): AgentContextCheckpoint | null {
  const throughSequence = Number(row.through_sequence);
  if (!Number.isSafeInteger(throughSequence) || throughSequence <= 0) return null;

  let summary: unknown;
  if (row.status === 'completed') {
    if (!row.finished_at || !row.summary_json) return null;
    if (Buffer.byteLength(row.summary_json, 'utf8') > MAX_CONTEXT_CHECKPOINT_SUMMARY_BYTES) {
      return null;
    }
    try {
      summary = parseAgentConversationSummary(row.summary_json);
    } catch {
      return null;
    }
  }

  return {
    ...(row.base_checkpoint_id ? { baseCheckpointId: row.base_checkpoint_id } : {}),
    createdAt: row.created_at,
    ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
    id: row.id,
    model: row.model,
    profileId: row.profile_id,
    sessionId: row.session_id,
    status: row.status,
    ...(row.status === 'completed' ? { summary } : {}),
    throughMessageId: row.through_message_id,
    throughSequence,
  };
}

const SESSION_SELECT = `
  SELECT
    sessions.group_id, sessions.permission_mode, sessions.archived_at, sessions.metadata_revision,
    sessions.id,
    sessions.library_id,
    sessions.title,
    sessions.last_message_preview,
    sessions.created_at,
    sessions.updated_at,
    COUNT(CASE
      WHEN messages.role = 'user' THEN messages.id
      WHEN messages.role = 'assistant'
        AND messages.assistant_phase = 'final'
        AND messages.assistant_status = 'completed' THEN messages.id
      ELSE NULL
    END) AS message_count,
    (
      SELECT runs.status
      FROM agent_runs AS runs
      WHERE runs.session_id = sessions.id
      ORDER BY runs.created_at DESC, runs.rowid DESC
      LIMIT 1
    ) AS last_run_status
  FROM agent_sessions AS sessions
  LEFT JOIN agent_messages AS messages ON messages.session_id = sessions.id
`;

const GROUP_SELECT = `SELECT groups.*, COUNT(sessions.id) AS session_count
  FROM agent_session_groups AS groups LEFT JOIN agent_sessions AS sessions
    ON sessions.group_id = groups.id AND sessions.archived_at IS NULL`;

async function ensureSessionOrganizationSchema(database: sqlite3.Database): Promise<void> {
  await exec(database, `CREATE TABLE IF NOT EXISTS agent_session_groups (
    id TEXT PRIMARY KEY, backend_scope TEXT NOT NULL, account_scope TEXT NOT NULL, library_id INTEGER NOT NULL,
    name TEXT NOT NULL, name_key TEXT NOT NULL, directories_json TEXT NOT NULL DEFAULT '[]',
    access TEXT NOT NULL CHECK (access IN ('read', 'read-write')),
    revision INTEGER NOT NULL DEFAULT 1, policy_revision INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE(backend_scope, account_scope, library_id, name_key)
  );`);
  const columns = new Set((await all<{ name: string }>(database, 'PRAGMA table_info(agent_sessions)')).map(row => row.name));
  for (const [name, definition] of [
    ['group_id', 'TEXT REFERENCES agent_session_groups(id)'],
    ['permission_mode', "TEXT NOT NULL DEFAULT 'ask' CHECK(permission_mode IN ('ask', 'group', 'full-access'))"],
    ['metadata_revision', 'INTEGER NOT NULL DEFAULT 1'],
  ]) if (!columns.has(name)) await exec(database, `ALTER TABLE agent_sessions ADD COLUMN ${name} ${definition}`);
  await exec(database, `
    CREATE INDEX IF NOT EXISTS agent_sessions_group_idx ON agent_sessions(group_id, archived_at, updated_at DESC, id DESC);
    DROP TRIGGER IF EXISTS agent_sessions_validate_group_insert;
    DROP TRIGGER IF EXISTS agent_sessions_validate_group_update;
    DROP TRIGGER IF EXISTS agent_sessions_organization_idle;
    DROP TRIGGER IF EXISTS agent_session_groups_policy_idle;
    DROP TRIGGER IF EXISTS agent_session_groups_delete;
    DROP TRIGGER IF EXISTS agent_runs_require_active_session;
    DROP TRIGGER IF EXISTS agent_runs_library_access_immutable;
    CREATE TRIGGER agent_sessions_validate_group_insert BEFORE INSERT ON agent_sessions BEGIN
      SELECT CASE WHEN NEW.permission_mode = 'group' AND NEW.group_id IS NULL
        THEN RAISE(ABORT, 'Group access requires a session group') END;
      SELECT CASE WHEN NEW.group_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agent_session_groups
        WHERE id = NEW.group_id AND backend_scope = NEW.backend_scope AND account_scope = NEW.account_scope AND library_id = NEW.library_id)
        THEN RAISE(ABORT, 'Session group owner mismatch') END;
    END;
    CREATE TRIGGER agent_sessions_validate_group_update BEFORE UPDATE OF group_id, permission_mode ON agent_sessions BEGIN
      SELECT CASE WHEN NEW.permission_mode = 'group' AND NEW.group_id IS NULL
        THEN RAISE(ABORT, 'Group access requires a session group') END;
      SELECT CASE WHEN NEW.group_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agent_session_groups
        WHERE id = NEW.group_id AND backend_scope = NEW.backend_scope AND account_scope = NEW.account_scope AND library_id = NEW.library_id)
        THEN RAISE(ABORT, 'Session group owner mismatch') END;
    END;
    CREATE TRIGGER agent_sessions_organization_idle BEFORE UPDATE OF group_id, archived_at ON agent_sessions
    WHEN (NEW.group_id IS NOT OLD.group_id OR NEW.archived_at IS NOT OLD.archived_at)
      AND EXISTS (SELECT 1 FROM agent_runs WHERE session_id = OLD.id AND status IN ('running','preparing','awaiting_approval','awaiting_interaction'))
    BEGIN SELECT RAISE(ABORT, 'Agent session is running'); END;
    CREATE TRIGGER agent_session_groups_policy_idle BEFORE UPDATE OF directories_json, access ON agent_session_groups
    WHEN (NEW.directories_json <> OLD.directories_json OR NEW.access <> OLD.access)
      AND EXISTS (SELECT 1 FROM agent_sessions AS s JOIN agent_runs AS r ON r.session_id = s.id
        WHERE s.group_id = OLD.id AND r.status IN ('running','preparing','awaiting_approval','awaiting_interaction'))
    BEGIN SELECT RAISE(ABORT, 'Agent group is running'); END;
    CREATE TRIGGER agent_session_groups_delete BEFORE DELETE ON agent_session_groups BEGIN
      SELECT CASE WHEN EXISTS (SELECT 1 FROM agent_sessions AS s JOIN agent_runs AS r ON r.session_id = s.id
        WHERE s.group_id = OLD.id AND r.status IN ('running','preparing','awaiting_approval','awaiting_interaction'))
        THEN RAISE(ABORT, 'Agent group is running') END;
      UPDATE agent_sessions SET group_id = NULL, permission_mode = CASE WHEN permission_mode = 'group' THEN 'ask' ELSE permission_mode END,
        metadata_revision = metadata_revision + 1 WHERE group_id = OLD.id;
    END;
    CREATE TRIGGER agent_runs_require_active_session BEFORE INSERT ON agent_runs
    WHEN NOT EXISTS (SELECT 1 FROM agent_sessions WHERE id = NEW.session_id AND archived_at IS NULL)
    BEGIN SELECT RAISE(ABORT, 'Cannot run an archived session'); END;
    CREATE TRIGGER agent_runs_library_access_immutable BEFORE UPDATE OF library_access_json ON agent_runs
    WHEN NEW.library_access_json IS NOT OLD.library_access_json
    BEGIN SELECT RAISE(ABORT, 'Agent Run directory policy is immutable'); END;
  `);
}

const CONTEXT_CHECKPOINT_SELECT = `
  SELECT
    checkpoint.rowid AS checkpoint_rowid,
    checkpoint.id,
    checkpoint.session_id,
    checkpoint.base_checkpoint_id,
    checkpoint.through_message_id,
    checkpoint.through_sequence,
    checkpoint.status,
    checkpoint.summary_json,
    checkpoint.profile_id,
    checkpoint.model,
    checkpoint.created_at,
    checkpoint.finished_at
  FROM agent_context_checkpoints AS checkpoint
`;

const MESSAGE_SELECT_COLUMNS = `
  (SELECT attachments_json FROM agent_runs WHERE agent_runs.id = agent_messages.run_id) AS attachments_json,
  id,
  session_id,
  run_id,
  role,
  content,
  tool_call_id,
  tool_name,
  assistant_phase,
  assistant_status,
  assistant_turn_ordinal,
  revision,
  created_at,
  updated_at,
  finished_at
`;

async function ensureRunColumns(database: sqlite3.Database): Promise<void> {
  const existingColumns = new Set(
    (await all<{ name: string }>(database, 'PRAGMA table_info(agent_runs)'))
      .map(column => column.name),
  );
  for (const [name, definition] of RUN_RUNTIME_COLUMNS) {
    if (!existingColumns.has(name)) {
      await exec(database, `ALTER TABLE agent_runs ADD COLUMN ${name} ${definition}`);
    }
  }
  await exec(database, `
    DROP TRIGGER IF EXISTS agent_runs_validate_continuation;
    DROP TRIGGER IF EXISTS agent_runs_continuation_immutable;
    CREATE TRIGGER agent_runs_validate_continuation
    BEFORE INSERT ON agent_runs WHEN NEW.resumes_run_id IS NOT NULL
    BEGIN
      SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM agent_runs AS previous
        WHERE previous.id = NEW.resumes_run_id AND previous.session_id = NEW.session_id
          AND previous.status = 'cancelled' AND previous.user_prompt = NEW.user_prompt
          AND previous.rowid = (SELECT MAX(rowid) FROM agent_runs WHERE session_id = NEW.session_id)
      ) THEN RAISE(ABORT, 'Agent continuation requires the latest cancelled run in the same session') END;
    END;
    CREATE TRIGGER agent_runs_continuation_immutable
    BEFORE UPDATE OF resumes_run_id ON agent_runs
    WHEN NEW.resumes_run_id IS NOT OLD.resumes_run_id
    BEGIN
      SELECT RAISE(ABORT, 'Agent continuation identity is immutable');
    END;
  `);
}

async function ensureMessageAssistantSchema(
  database: sqlite3.Database,
  manageTransaction: boolean,
): Promise<void> {
  const existingColumns = new Set(
    (await all<{ name: string }>(database, 'PRAGMA table_info(agent_messages)'))
      .map(column => column.name),
  );
  const requiresHistoryReset = MESSAGE_ASSISTANT_COLUMNS.some(
    ([name]) => !existingColumns.has(name),
  );
  if (manageTransaction) await exec(database, 'BEGIN IMMEDIATE;');
  try {
    for (const [name, definition] of MESSAGE_ASSISTANT_COLUMNS) {
      if (!existingColumns.has(name)) {
        await exec(database, `ALTER TABLE agent_messages ADD COLUMN ${name} ${definition}`);
      }
    }
    if (requiresHistoryReset) {
      const tableNames = new Set(
        (await all<{ name: string }>(database, `
          SELECT name FROM sqlite_master WHERE type = 'table'
        `)).map(row => row.name),
      );
      for (const table of [
        'agent_context_checkpoints',
        'agent_tool_runs',
        'agent_messages',
        'agent_runs',
        'agent_sessions',
      ]) {
        if (tableNames.has(table)) await exec(database, `DELETE FROM ${table};`);
      }
    }
    await exec(database, `
      UPDATE agent_messages
      SET updated_at = created_at
      WHERE updated_at IS NULL OR trim(updated_at) = '';
    `);
    await exec(database, `
    DROP TRIGGER IF EXISTS agent_messages_update_session;
    DROP TRIGGER IF EXISTS agent_messages_validate_assistant_insert;
    DROP TRIGGER IF EXISTS agent_messages_validate_assistant_update;
    DROP TRIGGER IF EXISTS agent_runs_create_user_message;
    DROP TRIGGER IF EXISTS agent_runs_validate_assistant_terminal;
    DROP TRIGGER IF EXISTS agent_runs_update_session_terminal;

    CREATE UNIQUE INDEX IF NOT EXISTS agent_messages_run_assistant_turn_idx
      ON agent_messages (run_id, assistant_turn_ordinal)
      WHERE role = 'assistant'
        AND assistant_turn_ordinal IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS agent_messages_run_assistant_final_idx
      ON agent_messages (run_id)
      WHERE role = 'assistant'
        AND assistant_phase = 'final'
        AND assistant_status = 'completed';

    CREATE UNIQUE INDEX IF NOT EXISTS agent_messages_run_assistant_streaming_idx
      ON agent_messages (run_id)
      WHERE role = 'assistant'
        AND assistant_status = 'streaming';

    CREATE TRIGGER agent_messages_validate_assistant_insert
    BEFORE INSERT ON agent_messages
    BEGIN
      SELECT CASE WHEN NEW.updated_at IS NULL OR trim(NEW.updated_at) = ''
        THEN RAISE(ABORT, 'Agent message updated time is required') END;
      SELECT CASE WHEN NEW.role <> 'assistant' AND (
        NEW.assistant_phase IS NOT NULL
        OR NEW.assistant_status IS NOT NULL
        OR NEW.assistant_turn_ordinal IS NOT NULL
        OR NEW.finished_at IS NOT NULL
        OR NEW.revision <> 1
        OR NEW.updated_at IS NOT NEW.created_at
      ) THEN RAISE(ABORT, 'Non-assistant message cannot carry assistant state') END;
      SELECT CASE WHEN NEW.role = 'assistant'
        AND (
          NEW.run_id IS NULL
          OR NEW.assistant_phase IS NULL
          OR NEW.assistant_phase <> 'unknown'
          OR NEW.assistant_status <> 'streaming'
          OR NEW.assistant_turn_ordinal IS NULL
          OR NEW.assistant_turn_ordinal <= 0
          OR NEW.revision <> 1
          OR NEW.finished_at IS NOT NULL
        )
      THEN RAISE(ABORT, 'Structured assistant item must start streaming') END;
    END;

    CREATE TRIGGER agent_messages_validate_assistant_update
    BEFORE UPDATE ON agent_messages
    BEGIN
      SELECT CASE WHEN
        NEW.id IS NOT OLD.id
        OR NEW.session_id IS NOT OLD.session_id
        OR NEW.run_id IS NOT OLD.run_id
        OR NEW.sequence IS NOT OLD.sequence
        OR NEW.role IS NOT OLD.role
        OR NEW.tool_call_id IS NOT OLD.tool_call_id
        OR NEW.tool_name IS NOT OLD.tool_name
        OR NEW.assistant_turn_ordinal IS NOT OLD.assistant_turn_ordinal
        OR NEW.created_at IS NOT OLD.created_at
      THEN RAISE(ABORT, 'Agent assistant item identity is immutable') END;
      SELECT CASE WHEN OLD.role <> 'assistant' OR OLD.assistant_phase IS NULL
        THEN RAISE(ABORT, 'Only structured assistant items can be updated') END;
      SELECT CASE WHEN OLD.assistant_status <> 'streaming'
        THEN RAISE(ABORT, 'Terminal assistant item cannot be updated') END;
      SELECT CASE WHEN NEW.revision <> OLD.revision + 1
        THEN RAISE(ABORT, 'Agent assistant item revision must advance once') END;
      SELECT CASE WHEN length(NEW.content) < length(OLD.content)
        OR substr(NEW.content, 1, length(OLD.content)) <> OLD.content
      THEN RAISE(ABORT, 'Agent assistant item content must append') END;
      SELECT CASE WHEN NOT (
        (
          NEW.assistant_phase = 'unknown'
          AND NEW.assistant_status = 'streaming'
          AND NEW.finished_at IS NULL
        )
        OR (
          NEW.assistant_phase IN ('commentary', 'final')
          AND NEW.assistant_status = 'completed'
          AND NEW.finished_at IS NOT NULL
        )
        OR (
          NEW.assistant_phase = 'unknown'
          AND NEW.assistant_status IN ('failed', 'cancelled', 'interrupted')
          AND NEW.finished_at IS NOT NULL
        )
      ) THEN RAISE(ABORT, 'Agent assistant item transition is invalid') END;
      SELECT CASE WHEN NEW.assistant_phase = 'final'
        AND trim(NEW.content) = ''
      THEN RAISE(ABORT, 'Agent final assistant item cannot be empty') END;
    END;

    CREATE TRIGGER agent_runs_create_user_message
    AFTER INSERT ON agent_runs
    BEGIN
      INSERT INTO agent_messages (
        id, session_id, run_id, sequence, role, content,
        revision, created_at, updated_at
      )
      SELECT
        NEW.id || ':user',
        NEW.session_id,
        NEW.id,
        COALESCE(MAX(sequence), 0) + 1,
        'user',
        NEW.user_prompt,
        1,
        NEW.created_at,
        NEW.created_at
      FROM agent_messages
      WHERE session_id = NEW.session_id;
    END;

    CREATE TRIGGER agent_messages_update_session
    AFTER INSERT ON agent_messages
    WHEN NEW.role = 'user'
    BEGIN
      UPDATE agent_sessions
      SET
        last_message_preview = substr(
          replace(replace(NEW.content, char(10), ' '), char(13), ' '),
          1,
          180
        ),
        updated_at = NEW.created_at
      WHERE id = NEW.session_id;
    END;

    CREATE TRIGGER agent_runs_validate_assistant_terminal
    BEFORE UPDATE OF status ON agent_runs
    WHEN NEW.status IN ('completed', 'failed', 'cancelled', 'interrupted')
    BEGIN
      SELECT CASE WHEN EXISTS (
        SELECT 1
        FROM agent_messages
        WHERE run_id = NEW.id
          AND role = 'assistant'
          AND assistant_status = 'streaming'
      ) THEN RAISE(ABORT, 'Agent Run still has a streaming assistant item') END;
      SELECT CASE WHEN NEW.status = 'completed'
        AND EXISTS (
          SELECT 1 FROM agent_messages
          WHERE run_id = NEW.id
            AND role = 'assistant'
            AND assistant_phase IS NOT NULL
        )
        AND 1 <> (
          SELECT COUNT(*) FROM agent_messages
          WHERE run_id = NEW.id
            AND role = 'assistant'
            AND assistant_phase = 'final'
            AND assistant_status = 'completed'
        )
      THEN RAISE(ABORT, 'Structured Agent Run requires exactly one final item') END;
      SELECT CASE WHEN NEW.status IN ('failed', 'cancelled', 'interrupted')
        AND EXISTS (
          SELECT 1 FROM agent_messages
          WHERE run_id = NEW.id
            AND role = 'assistant'
            AND assistant_phase = 'final'
            AND assistant_status = 'completed'
        )
      THEN RAISE(ABORT, 'Unsuccessful Agent Run cannot own a final item') END;
    END;

    CREATE TRIGGER agent_runs_update_session_terminal
    AFTER UPDATE OF status ON agent_runs
    WHEN NEW.status IN ('completed', 'failed', 'cancelled', 'interrupted')
      AND OLD.status NOT IN ('completed', 'failed', 'cancelled', 'interrupted')
    BEGIN
      UPDATE agent_sessions
      SET updated_at = NEW.updated_at
      WHERE id = NEW.session_id;
    END;
    `);
    if (manageTransaction) await exec(database, 'COMMIT;');
  } catch (error) {
    if (manageTransaction) await exec(database, 'ROLLBACK;').catch(() => undefined);
    throw error;
  }

}

async function ensureToolRunColumns(database: sqlite3.Database): Promise<void> {
  const existingColumns = new Set(
    (await all<{ name: string }>(database, 'PRAGMA table_info(agent_tool_runs)'))
      .map(column => column.name),
  );
  for (const [name, definition] of [
    ...TOOL_APPROVAL_COLUMNS,
    ...TOOL_PROGRESS_COLUMNS,
    ...TOOL_INTERACTION_COLUMNS,
    ...TOOL_PREPARATION_COLUMNS,
    ...TOOL_RUNTIME_COLUMNS,
  ]) {
    if (!existingColumns.has(name)) {
      await exec(database, `ALTER TABLE agent_tool_runs ADD COLUMN ${name} ${definition}`);
    }
  }
  await exec(database, `
    CREATE UNIQUE INDEX IF NOT EXISTS agent_tool_runs_approval_idx
      ON agent_tool_runs (approval_id)
      WHERE approval_id IS NOT NULL;
  `);
  await exec(database, `
    CREATE UNIQUE INDEX IF NOT EXISTS agent_tool_runs_interaction_idx
      ON agent_tool_runs (interaction_id)
      WHERE interaction_id IS NOT NULL;
  `);
  await exec(database, `
    UPDATE agent_tool_runs AS current
    SET ordinal = (
      SELECT COUNT(*)
      FROM agent_tool_runs AS earlier
      WHERE earlier.run_id = current.run_id
        AND earlier.rowid <= current.rowid
    )
    WHERE ordinal <= 0;
  `);
  await exec(database, `
    CREATE UNIQUE INDEX IF NOT EXISTS agent_tool_runs_run_ordinal_idx
      ON agent_tool_runs (run_id, ordinal);
  `);
  await exec(database, `
    CREATE UNIQUE INDEX IF NOT EXISTS agent_tool_runs_run_plan_step_idx
      ON agent_tool_runs (run_id, plan_step_id)
      WHERE plan_step_id IS NOT NULL;
  `);
}

async function ensureToolPluginSourceTriggers(database: sqlite3.Database): Promise<void> {
  const source = 'NEW.plugin_source_json';
  const boundedText = (field: string, maximum: number): string => `
    COALESCE(json_type(${source}, '$.${field}'), '') <> 'text'
    OR length(CAST(json_extract(${source}, '$.${field}') AS BLOB)) NOT BETWEEN 1 AND ${maximum}
  `;
  await exec(database, `
    DROP TRIGGER IF EXISTS agent_tool_runs_validate_plugin_source_insert;
    DROP TRIGGER IF EXISTS agent_tool_runs_plugin_source_is_immutable;
    CREATE TRIGGER agent_tool_runs_validate_plugin_source_insert
    BEFORE INSERT ON agent_tool_runs
    WHEN ${source} IS NOT NULL AND CASE
      WHEN typeof(${source}) <> 'text'
        OR length(CAST(${source} AS BLOB)) > ${MAX_PLUGIN_TOOL_SOURCE_BYTES}
        OR NOT json_valid(${source}) THEN 1
      ELSE (
        ${strictJsonObjectInvalidSql(source, PLUGIN_TOOL_SOURCE_FIELDS)}
        OR ${boundedText('pluginId', 96)}
        OR ${boundedText('pluginVersion', 20)}
        OR ${boundedText('toolId', 128)}
        OR ${boundedText('packageFingerprint', 64)}
        OR ${boundedText('registrationId', 76)}
        OR json_extract(${source}, '$.pluginId') GLOB '*[^a-z0-9.-]*'
        OR json_extract(${source}, '$.pluginVersion') GLOB '*[^0-9.]*'
        OR json_extract(${source}, '$.toolId') GLOB '*[^a-z0-9.-]*'
        OR json_extract(${source}, '$.toolId') <> NEW.tool_name
        OR NEW.tool_kind <> 'business'
        OR substr(json_extract(${source}, '$.toolId'), 1,
          length(json_extract(${source}, '$.pluginId')) + 1)
          <> json_extract(${source}, '$.pluginId') || '.'
        OR length(json_extract(${source}, '$.packageFingerprint')) <> 64
        OR json_extract(${source}, '$.packageFingerprint') GLOB '*[^a-f0-9]*'
        OR length(json_extract(${source}, '$.registrationId')) <> 76
        OR substr(json_extract(${source}, '$.registrationId'), 1, 12) <> 'plugin-tool:'
        OR substr(json_extract(${source}, '$.registrationId'), 13) GLOB '*[^a-f0-9]*'
      ) END
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool plugin source is invalid');
    END;
    CREATE TRIGGER agent_tool_runs_plugin_source_is_immutable
    BEFORE UPDATE OF plugin_source_json ON agent_tool_runs
    WHEN NEW.plugin_source_json IS NOT OLD.plugin_source_json
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool plugin source is immutable');
    END;
  `);
}

interface StoredPreparedActionRow {
  id: string;
  prepared_action_json: string;
}

interface StoredPreparedActionField {
  key: string;
}

async function reconcileStoredPreparedActions(database: sqlite3.Database): Promise<void> {
  const rows = await all<StoredPreparedActionRow>(database, `
    SELECT id, prepared_action_json
    FROM agent_tool_runs
    WHERE prepared_action_json IS NOT NULL
  `);
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.prepared_action_json) as unknown;
      const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null;
      if (source) {
        const duplicateFields = await all<StoredPreparedActionField>(
          database,
          `
            SELECT CAST(key AS TEXT) AS key
            FROM json_tree(?)
            WHERE key IS NOT NULL
            GROUP BY parent, key
            HAVING COUNT(*) > 1
            LIMIT 1
          `,
          [row.prepared_action_json],
        );
        if (duplicateFields.length > 0) {
          throw new Error('prepared action contains duplicate fields');
        }
      }
      const hasKind = source
        ? Object.prototype.hasOwnProperty.call(source, 'kind')
        : false;
      const hasVersion = source
        ? Object.prototype.hasOwnProperty.call(source, 'version')
        : false;
      if (hasKind !== hasVersion) throw new Error('prepared action discriminator is partial');
      const candidate = source && !hasKind
        ? {
            ...source,
            kind: AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_KIND,
            version: AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_VERSION,
          }
        : parsed;
      const normalized = normalizeAgentPreparedActionPublicForMain(candidate);
      await run(database, `
        UPDATE agent_tool_runs
        SET prepared_action_json = ?
        WHERE id = ?
      `, [JSON.stringify(normalized), row.id]);
    } catch {
      throw new Error(`Agent Tool prepared action 无法升级：${row.id}`);
    }
  }
}

async function ensureToolPreparationTriggers(
  database: sqlite3.Database,
  manageTransaction: boolean,
): Promise<void> {
  const validation = `
    SELECT CASE WHEN
      (NEW.prepared_action_id IS NULL) <> (NEW.prepared_action_json IS NULL)
      OR (NEW.prepared_action_id IS NULL) <> (NEW.prepared_snapshot_hash IS NULL)
    THEN RAISE(ABORT, 'Agent Tool preparation fields must be set atomically') END;
    SELECT CASE WHEN NEW.prepared_action_id IS NOT NULL AND (
      typeof(NEW.prepared_action_id) <> 'text'
      OR typeof(NEW.prepared_action_json) <> 'text'
      OR typeof(NEW.prepared_snapshot_hash) <> 'text'
      OR typeof(NEW.approval_input_hash) <> 'text'
      OR NEW.approval_input_hash <> NEW.prepared_snapshot_hash
      OR trim(NEW.prepared_action_id) = ''
      OR length(NEW.prepared_action_id) > 200
      OR length(CAST(NEW.prepared_snapshot_hash AS BLOB)) <> 64
      OR instr(CAST(NEW.prepared_snapshot_hash AS BLOB), X'00') > 0
      OR NEW.prepared_snapshot_hash GLOB '*[^0-9a-f]*'
      OR json_valid(NEW.prepared_action_json) <> 1
    ) THEN RAISE(ABORT, 'Agent Tool preparation identity is invalid') END;
    SELECT CASE WHEN NEW.prepared_action_json IS NOT NULL
      AND json_valid(NEW.prepared_action_json) = 1
      AND (
        json_type(NEW.prepared_action_json) <> 'object'
        OR instr(
          lower(${PREPARED_ACTION_JSON_WITHOUT_ESCAPED_BACKSLASHES_SQL}),
          char(92) || 'u0000'
        ) > 0
        OR COALESCE(json_type(NEW.prepared_action_json, '$.kind'), '') <> 'text'
        OR (json_extract(NEW.prepared_action_json, '$.kind') <> NEW.tool_name AND NOT (${PLUGIN_RENAME_ACTION_IDENTITY_SQL}) AND NOT (${PLUGIN_FILE_OUTPUT_ACTION_IDENTITY_SQL}))
        OR COALESCE(json_type(NEW.prepared_action_json, '$.version'), '') <> 'integer'
        OR NOT (${PREPARED_ACTION_SUPPORTED_IDENTITY_SQL})
        OR (json_extract(NEW.prepared_action_json, '$.kind') = ${sqlText(AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND)}
          AND (${PLUGIN_RENAME_PREPARED_ACTION_INVALID_SQL}))
        OR (json_extract(NEW.prepared_action_json, '$.kind') = ${sqlText(AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_KIND)}
          AND (${PLUGIN_FILE_OUTPUT_PREPARED_ACTION_INVALID_SQL}))
        OR (
          json_extract(NEW.prepared_action_json, '$.kind')
            = ${sqlText(AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_KIND)}
          AND CAST(json_extract(NEW.prepared_action_json, '$.version') AS INTEGER)
            = ${AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_VERSION}
          AND (
            COALESCE(json_type(NEW.prepared_action_json, '$.libraryId'), '') <> 'integer'
            OR CAST(json_extract(NEW.prepared_action_json, '$.libraryId') AS INTEGER) <= 0
            OR CAST(json_extract(NEW.prepared_action_json, '$.libraryId') AS INTEGER)
              > ${MAX_SAFE_SQLITE_AGENT_ID}
            OR COALESCE(json_type(NEW.prepared_action_json, '$.sourceNodeId'), '') <> 'integer'
            OR CAST(json_extract(NEW.prepared_action_json, '$.sourceNodeId') AS INTEGER) <= 0
            OR CAST(json_extract(NEW.prepared_action_json, '$.sourceNodeId') AS INTEGER)
              > ${MAX_SAFE_SQLITE_AGENT_ID}
            OR COALESCE(json_type(NEW.prepared_action_json, '$.destination'), '') <> 'text'
            OR json_extract(NEW.prepared_action_json, '$.destination')
              NOT IN ('library', 'local')
            OR COALESCE(json_type(NEW.prepared_action_json, '$.fallbackPolicy'), '') <> 'text'
            OR json_extract(NEW.prepared_action_json, '$.fallbackPolicy')
              NOT IN ('prompt_local', 'none')
            OR (
              json_extract(NEW.prepared_action_json, '$.destination') = 'local'
              AND json_extract(NEW.prepared_action_json, '$.fallbackPolicy') <> 'none'
            )
            OR COALESCE(json_type(NEW.prepared_action_json, '$.conflictPolicy'), '') <> 'text'
            OR json_extract(NEW.prepared_action_json, '$.conflictPolicy')
              NOT IN ('auto_rename', 'error', 'replace')
            OR COALESCE(json_type(NEW.prepared_action_json, '$.outputFileName'), '') <> 'text'
            OR trim(json_extract(NEW.prepared_action_json, '$.outputFileName')) = ''
            OR json_extract(NEW.prepared_action_json, '$.outputFileName') <> trim(
              json_extract(NEW.prepared_action_json, '$.outputFileName'),
              ${PREPARED_ACTION_TRIM_CHARACTERS_SQL}
            )
            OR length(json_extract(NEW.prepared_action_json, '$.outputFileName')) > 255
            OR json_extract(NEW.prepared_action_json, '$.outputFileName') IN ('.', '..')
            OR instr(json_extract(NEW.prepared_action_json, '$.outputFileName'), '/') > 0
            OR instr(json_extract(NEW.prepared_action_json, '$.outputFileName'), '\\') > 0
            OR ${PREPARED_ACTION_OUTPUT_FILE_NAME_CONTROL_SQL}
            OR COALESCE(json_type(NEW.prepared_action_json, '$.outputFormat'), '') <> 'text'
            OR json_extract(NEW.prepared_action_json, '$.outputFormat')
              NOT IN ('m4a', 'mp3', 'wav')
            OR COALESCE(json_type(NEW.prepared_action_json, '$.targetLabel'), '') <> 'text'
            OR trim(json_extract(NEW.prepared_action_json, '$.targetLabel')) = ''
            OR json_extract(NEW.prepared_action_json, '$.targetLabel') <> trim(
              json_extract(NEW.prepared_action_json, '$.targetLabel'),
              ${PREPARED_ACTION_TRIM_CHARACTERS_SQL}
            )
            OR length(json_extract(NEW.prepared_action_json, '$.targetLabel')) > 500
            OR ${PREPARED_ACTION_TARGET_LABEL_CONTROL_SQL}
            OR (
              json_extract(NEW.prepared_action_json, '$.destination') = 'library'
              AND (
                COALESCE(json_type(NEW.prepared_action_json, '$.parentId'), '') <> 'integer'
                OR CAST(json_extract(NEW.prepared_action_json, '$.parentId') AS INTEGER) <= 0
                OR CAST(json_extract(NEW.prepared_action_json, '$.parentId') AS INTEGER)
                  > ${MAX_SAFE_SQLITE_AGENT_ID}
              )
            )
            OR (
              json_extract(NEW.prepared_action_json, '$.destination') = 'local'
              AND json_type(NEW.prepared_action_json, '$.parentId') IS NOT NULL
            )
            OR EXISTS (
              SELECT 1
              FROM json_each(NEW.prepared_action_json) AS field
              WHERE field.key NOT IN (
                'conflictPolicy', 'destination', 'fallbackPolicy', 'kind', 'libraryId',
                'outputFileName', 'outputFormat', 'parentId', 'sourceNodeId', 'targetLabel',
                'version'
              )
            )
            OR (
              SELECT COUNT(*)
              FROM json_each(NEW.prepared_action_json)
            ) <> CASE
              WHEN json_extract(NEW.prepared_action_json, '$.destination') = 'library' THEN 11
              ELSE 10
            END
          )
        )
        OR (
          json_extract(NEW.prepared_action_json, '$.kind') = ${sqlText(AGENT_SHELL_RUN_TOOL_NAME)}
          AND CAST(json_extract(NEW.prepared_action_json, '$.version') AS INTEGER)
            = ${AGENT_SHELL_PREPARED_ACTION_VERSION}
          AND (${SHELL_PREPARED_ACTION_INVALID_SQL})
        )
        OR (
          json_extract(NEW.prepared_action_json, '$.kind')
            = ${sqlText(AGENT_FILE_STAGE_PREPARED_ACTION_KIND)}
          AND CAST(json_extract(NEW.prepared_action_json, '$.version') AS INTEGER)
            = ${AGENT_FILE_STAGE_PREPARED_ACTION_VERSION}
          AND (${FILE_STAGE_PREPARED_ACTION_INVALID_SQL})
        )
        OR (
          json_extract(NEW.prepared_action_json, '$.kind')
            = ${sqlText(AGENT_FILE_PUBLISH_PREPARED_ACTION_KIND)}
          AND CAST(json_extract(NEW.prepared_action_json, '$.version') AS INTEGER)
            = ${AGENT_FILE_PUBLISH_PREPARED_ACTION_VERSION}
          AND (${FILE_PUBLISH_PREPARED_ACTION_INVALID_SQL})
        )
        OR (
          json_extract(NEW.prepared_action_json, '$.kind')
            = ${sqlText(AGENT_FILE_UPLOAD_PREPARED_ACTION_KIND)}
          AND CAST(json_extract(NEW.prepared_action_json, '$.version') AS INTEGER)
            = ${AGENT_FILE_UPLOAD_PREPARED_ACTION_VERSION}
          AND (${FILE_UPLOAD_PREPARED_ACTION_INVALID_SQL})
        )
      )
    THEN RAISE(ABORT, 'Agent Tool prepared action is invalid') END;
  `;
  if (manageTransaction) await exec(database, 'BEGIN IMMEDIATE;');
  try {
    await exec(database, `
      DROP TRIGGER IF EXISTS agent_tool_runs_validate_preparation_insert;
      DROP TRIGGER IF EXISTS agent_tool_runs_validate_preparation_update;
    `);
    await reconcileStoredPreparedActions(database);
    await exec(database, `
      CREATE TRIGGER agent_tool_runs_validate_preparation_insert
      BEFORE INSERT ON agent_tool_runs
      BEGIN
        ${validation}
      END;
      CREATE TRIGGER agent_tool_runs_validate_preparation_update
      BEFORE UPDATE OF
        prepared_action_id, prepared_action_json, prepared_snapshot_hash, approval_input_hash
      ON agent_tool_runs
      BEGIN
        ${validation}
      END;
    `);
    await exec(database, `
      UPDATE agent_tool_runs
      SET prepared_action_json = prepared_action_json
      WHERE prepared_action_id IS NOT NULL
        OR prepared_action_json IS NOT NULL
        OR prepared_snapshot_hash IS NOT NULL;
    `);
    if (manageTransaction) await exec(database, 'COMMIT;');
  } catch (error) {
    if (manageTransaction) await exec(database, 'ROLLBACK;').catch(() => undefined);
    throw error;
  }
}

async function ensureRunPlanTriggers(
  database: sqlite3.Database,
  manageTransaction: boolean,
): Promise<void> {
  await exec(database, `
    ${manageTransaction ? 'BEGIN IMMEDIATE;' : ''}
    DROP TRIGGER IF EXISTS agent_runs_plan_must_start_empty;
    DROP TRIGGER IF EXISTS agent_runs_reject_replace;
    DROP TRIGGER IF EXISTS agent_runs_delete_only_with_session;
    DROP TRIGGER IF EXISTS agent_runs_validate_plan_on_update;
    DROP TRIGGER IF EXISTS agent_runs_set_plan_once_before_tools;
    DROP TRIGGER IF EXISTS agent_tool_runs_require_next_ordinal_on_insert;
    DROP TRIGGER IF EXISTS agent_tool_runs_reject_replace;
    DROP TRIGGER IF EXISTS agent_tool_runs_delete_only_with_run;
    DROP TRIGGER IF EXISTS agent_tool_runs_validate_kind_on_insert;
    DROP TRIGGER IF EXISTS agent_tool_runs_validate_plan_step_on_insert;
    DROP TRIGGER IF EXISTS agent_tool_runs_plan_step_is_immutable;

    UPDATE agent_tool_runs
    SET
      tool_kind = 'control',
      plan_step_id = NULL
    WHERE tool_name = 'skill.activate'
      AND (
        tool_kind <> 'control'
        OR plan_step_id IS NOT NULL
      );

    CREATE TRIGGER agent_runs_plan_must_start_empty
    BEFORE INSERT ON agent_runs
    WHEN NEW.plan_json IS NOT NULL
    BEGIN
      SELECT RAISE(ABORT, 'Agent Run plan must be set after creation');
    END;

    CREATE TRIGGER agent_runs_reject_replace
    BEFORE INSERT ON agent_runs
    WHEN EXISTS (
      SELECT 1 FROM agent_runs AS existing WHERE existing.id = NEW.id
    )
    BEGIN
      SELECT RAISE(ABORT, 'Agent Run identity cannot be replaced');
    END;

    CREATE TRIGGER agent_runs_delete_only_with_session
    BEFORE DELETE ON agent_runs
    WHEN EXISTS (
      SELECT 1 FROM agent_sessions WHERE id = OLD.session_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'Agent Run can only be deleted with its Session');
    END;

    CREATE TRIGGER agent_runs_validate_plan_on_update
    BEFORE UPDATE OF plan_json ON agent_runs
    WHEN NEW.plan_json IS NOT NULL
    BEGIN
      SELECT CASE
        WHEN json_valid(NEW.plan_json) = 0
          THEN RAISE(ABORT, 'Agent Run plan JSON is invalid')
        WHEN json_type(NEW.plan_json) <> 'object'
          OR json_type(NEW.plan_json, '$.version') <> 'integer'
          OR json_extract(NEW.plan_json, '$.version') <> 1
          OR json_type(NEW.plan_json, '$.createdAt') <> 'text'
          OR trim(json_extract(NEW.plan_json, '$.createdAt')) = ''
          OR length(json_extract(NEW.plan_json, '$.createdAt')) > 100
          OR json_type(NEW.plan_json, '$.steps') <> 'array'
          OR json_array_length(NEW.plan_json, '$.steps') NOT BETWEEN 2 AND 8
          OR (
            json_type(NEW.plan_json, '$.title') IS NOT NULL
            AND (
              json_type(NEW.plan_json, '$.title') <> 'text'
              OR trim(json_extract(NEW.plan_json, '$.title')) = ''
              OR length(json_extract(NEW.plan_json, '$.title')) > 80
            )
          )
          THEN RAISE(ABORT, 'Agent Run plan shape is invalid')
      END;
      SELECT CASE WHEN EXISTS (
        SELECT 1
        FROM json_each(NEW.plan_json) AS field
        WHERE field.key NOT IN ('createdAt', 'steps', 'title', 'version')
      )
        OR (
          SELECT COUNT(*) FROM json_each(NEW.plan_json) WHERE key = 'createdAt'
        ) <> 1
        OR (
          SELECT COUNT(*) FROM json_each(NEW.plan_json) WHERE key = 'steps'
        ) <> 1
        OR (
          SELECT COUNT(*) FROM json_each(NEW.plan_json) WHERE key = 'version'
        ) <> 1
        OR (
          SELECT COUNT(*) FROM json_each(NEW.plan_json) WHERE key = 'title'
        ) > 1
      THEN RAISE(ABORT, 'Agent Run plan fields are invalid') END;
      SELECT CASE WHEN EXISTS (
        SELECT 1
        FROM json_each(NEW.plan_json, '$.steps') AS step
        WHERE json_type(step.value) <> 'object'
          OR json_type(step.value, '$.id') <> 'text'
          OR trim(json_extract(step.value, '$.id')) = ''
          OR length(json_extract(step.value, '$.id')) > 200
          OR json_type(step.value, '$.ordinal') <> 'integer'
          OR CAST(json_extract(step.value, '$.ordinal') AS INTEGER) <> CAST(step.key AS INTEGER) + 1
          OR json_type(step.value, '$.title') <> 'text'
          OR trim(json_extract(step.value, '$.title')) = ''
          OR length(json_extract(step.value, '$.title')) > 100
          OR json_type(step.value, '$.expectedToolName') <> 'text'
          OR trim(json_extract(step.value, '$.expectedToolName')) = ''
          OR length(json_extract(step.value, '$.expectedToolName')) > 120
      ) THEN RAISE(ABORT, 'Agent Run plan step is invalid') END;
      SELECT CASE WHEN EXISTS (
        SELECT 1
        FROM json_each(NEW.plan_json, '$.steps') AS step
        WHERE EXISTS (
          SELECT 1
          FROM json_each(step.value) AS field
          WHERE field.key NOT IN ('expectedToolName', 'id', 'ordinal', 'title')
        )
          OR (
            SELECT COUNT(*) FROM json_each(step.value) WHERE key = 'expectedToolName'
          ) <> 1
          OR (
            SELECT COUNT(*) FROM json_each(step.value) WHERE key = 'id'
          ) <> 1
          OR (
            SELECT COUNT(*) FROM json_each(step.value) WHERE key = 'ordinal'
          ) <> 1
          OR (
            SELECT COUNT(*) FROM json_each(step.value) WHERE key = 'title'
          ) <> 1
      ) THEN RAISE(ABORT, 'Agent Run plan step fields are invalid') END;
      SELECT CASE WHEN (
        SELECT COUNT(*)
        FROM json_each(NEW.plan_json, '$.steps')
      ) <> (
        SELECT COUNT(DISTINCT json_extract(step.value, '$.id'))
        FROM json_each(NEW.plan_json, '$.steps') AS step
      ) THEN RAISE(ABORT, 'Agent Run plan step id must be unique') END;
    END;

    CREATE TRIGGER agent_runs_set_plan_once_before_tools
    BEFORE UPDATE OF plan_json ON agent_runs
    BEGIN
      SELECT CASE
        WHEN NEW.plan_json IS NULL
          OR OLD.plan_json IS NOT NULL
          OR OLD.status NOT IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
          OR EXISTS (
            SELECT 1
            FROM agent_tool_runs
            WHERE run_id = OLD.id
              AND tool_kind = 'business'
          )
          OR NEW.revision <> OLD.revision + 1
          OR NEW.updated_at <> json_extract(NEW.plan_json, '$.createdAt')
          THEN RAISE(ABORT, 'Agent Run plan can only be set once before its first Tool')
      END;
    END;

    CREATE TRIGGER agent_tool_runs_require_next_ordinal_on_insert
    BEFORE INSERT ON agent_tool_runs
    WHEN EXISTS (
      SELECT 1
      FROM agent_runs
      WHERE id = NEW.run_id
        AND status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
    )
      AND NEW.ordinal <> COALESCE((
        SELECT MAX(existing.ordinal)
        FROM agent_tool_runs AS existing
        WHERE existing.run_id = NEW.run_id
      ), 0) + 1
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool ordinal must be the next value in its Run');
    END;

    CREATE TRIGGER agent_tool_runs_reject_replace
    BEFORE INSERT ON agent_tool_runs
    WHEN EXISTS (
      SELECT 1
      FROM agent_tool_runs AS existing
      WHERE existing.id = NEW.id
        OR (
          existing.run_id = NEW.run_id
          AND (
            existing.call_id = NEW.call_id
            OR existing.ordinal = NEW.ordinal
          )
        )
    )
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool run identity cannot be replaced');
    END;

    CREATE TRIGGER agent_tool_runs_delete_only_with_run
    BEFORE DELETE ON agent_tool_runs
    WHEN EXISTS (
      SELECT 1 FROM agent_runs WHERE id = OLD.run_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool run can only be deleted with its Run');
    END;

    CREATE TRIGGER agent_tool_runs_validate_kind_on_insert
    BEFORE INSERT ON agent_tool_runs
    WHEN NEW.tool_kind NOT IN ('business', 'control')
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool kind is invalid');
    END;

    CREATE TRIGGER agent_tool_runs_validate_plan_step_on_insert
    BEFORE INSERT ON agent_tool_runs
    WHEN NEW.plan_step_id IS NOT NULL
      AND (
        NEW.tool_kind <> 'business'
        OR NOT EXISTS (
          SELECT 1
          FROM agent_runs AS runs
          JOIN json_each(runs.plan_json, '$.steps') AS step
          WHERE runs.id = NEW.run_id
            AND json_extract(step.value, '$.id') = NEW.plan_step_id
            AND json_extract(step.value, '$.expectedToolName') = NEW.tool_name
            AND CAST(json_extract(step.value, '$.ordinal') AS INTEGER) = COALESCE((
              SELECT MAX(CAST(json_extract(linked_step.value, '$.ordinal') AS INTEGER))
              FROM agent_tool_runs AS linked_tool
              JOIN json_each(runs.plan_json, '$.steps') AS linked_step
                ON json_extract(linked_step.value, '$.id') = linked_tool.plan_step_id
              WHERE linked_tool.run_id = NEW.run_id
            ), 0) + 1
        )
      )
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool plan step association is invalid');
    END;

    CREATE TRIGGER agent_tool_runs_plan_step_is_immutable
    BEFORE UPDATE OF run_id, tool_name, tool_kind, ordinal, plan_step_id ON agent_tool_runs
    WHEN NEW.run_id IS NOT OLD.run_id
      OR NEW.tool_name IS NOT OLD.tool_name
      OR NEW.tool_kind IS NOT OLD.tool_kind
      OR NEW.ordinal IS NOT OLD.ordinal
      OR NEW.plan_step_id IS NOT OLD.plan_step_id
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool plan association identity is immutable');
    END;
    ${manageTransaction ? 'COMMIT;' : ''}
  `);
}

async function ensureRunFinalizationTriggers(
  database: sqlite3.Database,
  manageTransaction: boolean,
): Promise<void> {
  await exec(database, `
    ${manageTransaction ? 'BEGIN IMMEDIATE;' : ''}
    DROP TRIGGER IF EXISTS agent_runs_block_completed_with_open_tools;
    DROP TRIGGER IF EXISTS agent_runs_finalize_open_tools;
    DROP TRIGGER IF EXISTS agent_tool_runs_require_active_run_on_insert;
    DROP TRIGGER IF EXISTS agent_tool_runs_require_active_run_on_reactivation;

    CREATE TRIGGER agent_tool_runs_require_active_run_on_insert
    BEFORE INSERT ON agent_tool_runs
    WHEN NOT EXISTS (
      SELECT 1
      FROM agent_runs
      WHERE id = NEW.run_id
        AND status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
    )
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool requires an active Run');
    END;

    CREATE TRIGGER agent_tool_runs_require_active_run_on_reactivation
    BEFORE UPDATE OF status ON agent_tool_runs
    WHEN NEW.status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
      AND NOT EXISTS (
        SELECT 1
        FROM agent_runs
        WHERE id = NEW.run_id
          AND status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
      )
    BEGIN
      SELECT RAISE(ABORT, 'Agent Tool requires an active Run');
    END;

    CREATE TRIGGER agent_runs_block_completed_with_open_tools
    BEFORE UPDATE OF status ON agent_runs
    WHEN NEW.status = 'completed'
      AND EXISTS (
        SELECT 1
        FROM agent_tool_runs
        WHERE run_id = NEW.id
          AND status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
      )
    BEGIN
      SELECT RAISE(ABORT, 'Agent Run still has unfinished Tool');
    END;

    CREATE TRIGGER agent_runs_finalize_open_tools
    AFTER UPDATE OF status ON agent_runs
    WHEN NEW.status IN ('failed', 'cancelled', 'interrupted')
      AND OLD.status NOT IN ('completed', 'failed', 'cancelled', 'interrupted')
    BEGIN
      UPDATE agent_tool_runs
      SET
        status = CASE WHEN NEW.status = 'cancelled' THEN 'cancelled' ELSE 'interrupted' END,
        result_json = CASE
          WHEN NEW.status = 'cancelled'
            THEN '{"message":"Agent Run 已取消","ok":false}'
          ELSE '{"message":"Agent Run 已结束，未完成 Tool 已中断","ok":false}'
        END,
        approval_status = CASE
          WHEN approval_status = 'pending'
            THEN CASE WHEN NEW.status = 'cancelled' THEN 'cancelled' ELSE 'interrupted' END
          ELSE approval_status
        END,
        approval_decided_at = CASE
          WHEN approval_status = 'pending' THEN NEW.updated_at
          ELSE approval_decided_at
        END,
        interaction_status = CASE
          WHEN interaction_status = 'pending'
            THEN CASE WHEN NEW.status = 'cancelled' THEN 'cancelled' ELSE 'interrupted' END
          ELSE interaction_status
        END,
        interaction_decided_at = CASE
          WHEN interaction_status = 'pending' THEN NEW.updated_at
          ELSE interaction_decided_at
        END,
        revision = revision + 1,
        finished_at = NEW.updated_at
      WHERE run_id = NEW.id
        AND status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction');
    END;
    ${manageTransaction ? 'COMMIT;' : ''}
  `);
}

async function ensureContextCheckpointSchema(
  database: sqlite3.Database,
  manageTransaction: boolean,
): Promise<void> {
  await exec(database, `
    ${manageTransaction ? 'BEGIN IMMEDIATE;' : ''}
    ${CONTEXT_CHECKPOINT_TABLE_SQL}

    CREATE INDEX IF NOT EXISTS agent_context_checkpoints_session_completed_idx
      ON agent_context_checkpoints (
        session_id,
        status,
        through_sequence DESC,
        finished_at DESC
      );

    CREATE UNIQUE INDEX IF NOT EXISTS agent_context_checkpoints_one_started_idx
      ON agent_context_checkpoints (session_id)
      WHERE status = 'started';

    DROP TRIGGER IF EXISTS agent_context_checkpoints_validate_insert;
    DROP TRIGGER IF EXISTS agent_context_checkpoints_validate_transition;
    DROP TRIGGER IF EXISTS agent_context_checkpoints_delete_only_with_session;
    ${manageTransaction ? 'COMMIT;' : ''}
  `);

  const completedRows = await all<Pick<ContextCheckpointRow, 'id' | 'summary_json'>>(
    database,
    `SELECT id, summary_json
     FROM agent_context_checkpoints
     WHERE status = 'completed'`,
  );
  const invalidIds = completedRows.flatMap((row) => {
    if (!row.summary_json) return [row.id];
    try {
      parseAgentConversationSummary(row.summary_json);
      return [];
    } catch {
      return [row.id];
    }
  });
  if (invalidIds.length > 0) {
    if (manageTransaction) await exec(database, 'BEGIN IMMEDIATE;');
    try {
      for (const id of invalidIds) {
        await run(database, `
          UPDATE agent_context_checkpoints
          SET status = 'failed', summary_json = NULL,
              finished_at = COALESCE(finished_at, created_at)
          WHERE id = ? AND status = 'completed'
        `, [id]);
      }
      if (manageTransaction) await exec(database, 'COMMIT;');
    } catch (error) {
      if (manageTransaction) await exec(database, 'ROLLBACK;').catch(() => undefined);
      throw error;
    }
  }

  await exec(database, `
    ${manageTransaction ? 'BEGIN IMMEDIATE;' : ''}

    CREATE TRIGGER agent_context_checkpoints_validate_insert
    BEFORE INSERT ON agent_context_checkpoints
    BEGIN
      SELECT CASE
        WHEN NEW.status <> 'started'
          OR trim(NEW.id) = ''
          OR length(NEW.id) > ${MAX_CONTEXT_CHECKPOINT_ID_LENGTH}
          OR trim(NEW.profile_id) = ''
          OR length(NEW.profile_id) > ${MAX_CONTEXT_CHECKPOINT_PROFILE_ID_LENGTH}
          OR trim(NEW.model) = ''
          OR length(NEW.model) > ${MAX_CONTEXT_CHECKPOINT_MODEL_LENGTH}
          OR trim(NEW.created_at) = ''
          OR length(NEW.created_at) > 100
          THEN RAISE(ABORT, 'Agent context checkpoint fields are invalid')
      END;
      SELECT CASE WHEN NOT EXISTS (
        SELECT 1
        FROM agent_messages
        WHERE id = NEW.through_message_id
          AND session_id = NEW.session_id
          AND sequence = NEW.through_sequence
      ) THEN RAISE(ABORT, 'Agent context checkpoint boundary is invalid') END;
      SELECT CASE WHEN NEW.base_checkpoint_id IS NOT (
        SELECT checkpoint.id
        FROM agent_context_checkpoints AS checkpoint
        WHERE checkpoint.session_id = NEW.session_id
          AND checkpoint.status = 'completed'
        ORDER BY
          checkpoint.through_sequence DESC,
          checkpoint.finished_at DESC,
          checkpoint.rowid DESC
        LIMIT 1
      ) THEN RAISE(ABORT, 'Agent context checkpoint base is stale') END;
      SELECT CASE WHEN NEW.through_sequence <= COALESCE((
        SELECT MAX(checkpoint.through_sequence)
        FROM agent_context_checkpoints AS checkpoint
        WHERE checkpoint.session_id = NEW.session_id
          AND checkpoint.status = 'completed'
      ), 0) THEN RAISE(ABORT, 'Agent context checkpoint boundary must advance') END;
      SELECT CASE WHEN EXISTS (
        SELECT 1
        FROM agent_runs AS active_run
        WHERE active_run.session_id = NEW.session_id
          AND active_run.status NOT IN ('completed', 'failed', 'cancelled', 'interrupted')
          AND EXISTS (
            SELECT 1
            FROM agent_messages AS active_message
            WHERE active_message.run_id = active_run.id
              AND active_message.sequence <= NEW.through_sequence
          )
      ) THEN RAISE(ABORT, 'Agent context checkpoint cannot include an active Run') END;
      SELECT CASE WHEN EXISTS (
        SELECT 1
        FROM agent_messages AS included_message
        JOIN agent_messages AS remaining_message
          ON remaining_message.session_id = included_message.session_id
          AND remaining_message.run_id = included_message.run_id
        WHERE included_message.session_id = NEW.session_id
          AND included_message.run_id IS NOT NULL
          AND included_message.sequence <= NEW.through_sequence
          AND remaining_message.sequence > NEW.through_sequence
      ) THEN RAISE(ABORT, 'Agent context checkpoint cannot split a Run') END;
    END;

    CREATE TRIGGER agent_context_checkpoints_validate_transition
    BEFORE UPDATE ON agent_context_checkpoints
    BEGIN
      SELECT CASE WHEN
        NEW.id IS NOT OLD.id
        OR NEW.session_id IS NOT OLD.session_id
        OR NEW.base_checkpoint_id IS NOT OLD.base_checkpoint_id
        OR NEW.through_message_id IS NOT OLD.through_message_id
        OR NEW.through_sequence IS NOT OLD.through_sequence
        OR NEW.profile_id IS NOT OLD.profile_id
        OR NEW.model IS NOT OLD.model
        OR NEW.created_at IS NOT OLD.created_at
      THEN RAISE(ABORT, 'Agent context checkpoint identity is immutable') END;
      SELECT CASE WHEN OLD.status <> 'started'
        OR NEW.status NOT IN ('completed', 'failed', 'interrupted')
      THEN RAISE(ABORT, 'Agent context checkpoint can only finish once') END;
    END;

    CREATE TRIGGER agent_context_checkpoints_delete_only_with_session
    BEFORE DELETE ON agent_context_checkpoints
    WHEN EXISTS (
      SELECT 1 FROM agent_sessions WHERE id = OLD.session_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'Agent context checkpoint can only be deleted with its Session');
    END;
    ${manageTransaction ? 'COMMIT;' : ''}
  `);
}

async function isKnownIntermediateApprovalSchema(database: sqlite3.Database): Promise<boolean> {
  const requiredTables = new Set([
    'agent_messages',
    'agent_runs',
    'agent_sessions',
    'agent_tool_runs',
  ]);
  const tables = await all<{ name: string }>(database, `
    SELECT name
    FROM sqlite_master
    WHERE type = 'table'
  `);
  for (const table of tables) requiredTables.delete(table.name);
  if (requiredTables.size > 0) return false;

  const toolRunColumns = new Set(
    (await all<{ name: string }>(database, 'PRAGMA table_info(agent_tool_runs)'))
      .map(column => column.name),
  );
  return TOOL_APPROVAL_COLUMNS.every(([name]) => toolRunColumns.has(name));
}

async function configureDatabaseConnection(database: sqlite3.Database): Promise<void> {
  await exec(database, `
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
  `);
}

async function recoverInterruptedState(database: sqlite3.Database): Promise<void> {
  const recoveredAt = new Date().toISOString();
  await exec(database, 'BEGIN IMMEDIATE;');
  try {
    // An approved rename may have reached the backend before the process exited.
    // Persist its uncertainty before finalizing the Run: the generic Run trigger
    // otherwise replaces every still-open Tool result with a plain interruption.
    const recoverableRenames = await all<{
      id: string; run_id: string; tool_name: string; library_id: number;
      status: 'running' | 'completed'; result_json: string | null;
      plugin_source_json: string; prepared_action_json: string;
    }>(database, `
      SELECT tools.id, tools.run_id, tools.tool_name, sessions.library_id,
        tools.status, tools.result_json, tools.plugin_source_json, tools.prepared_action_json
      FROM agent_tool_runs AS tools
      JOIN agent_runs AS runs ON runs.id = tools.run_id
      JOIN agent_sessions AS sessions ON sessions.id = runs.session_id
      WHERE tools.status IN ('running', 'completed') AND tools.approval_status = 'approved'
        AND tools.plugin_source_json IS NOT NULL AND tools.prepared_action_json IS NOT NULL
        AND runs.status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
    `);
    const renameRuns = new Map<string, 'commit_unknown' | 'committed'>();
    const outputRuns = new Set<string>();
    for (const row of recoverableRenames) {
      let action: AgentPreparedActionPublic;
      let source: AgentPluginToolSource;
      try {
        action = normalizeAgentPreparedActionPublicForMain(JSON.parse(row.prepared_action_json));
        source = normalizeAgentPluginToolSource(JSON.parse(row.plugin_source_json), row.tool_name);
      } catch { continue; }
      if ((action.kind !== AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND && action.kind !== AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_KIND) || action.libraryId !== row.library_id
        || action.pluginId !== source.pluginId || action.pluginVersion !== source.pluginVersion
        || action.packageFingerprint !== source.packageFingerprint) continue;
      if (action.kind === AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_KIND) outputRuns.add(row.run_id);
      if (row.status === 'completed') {
        try {
          const receipt = JSON.parse(row.result_json || 'null') as AgentToolResult | null;
          const data = receipt?.data;
          if (receipt?.ok === true && data && typeof data === 'object' && !Array.isArray(data)) {
            const result = data as Record<string, unknown>;
            if ((action.kind === AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND ? result.mutationCommitState === 'committed' && result.atomic === true : result.uploadCommitState === 'committed') && result.operationId === action.operationId
              && result.libraryId === action.libraryId && !renameRuns.has(row.run_id)) {
              renameRuns.set(row.run_id, 'committed');
            }
          }
        } catch { /* A damaged historical receipt cannot establish a committed fact. */ }
        continue;
      }
      const result: AgentToolResult = { ok: false,
        message: action.kind === AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND ? '应用退出时重命名尚未确认提交结果，请先按操作ID核对，勿直接重复提交。' : '应用退出时文件产物尚未确认提交结果，请先查询回执，勿直接重复提交。',
        data: { ...(action.kind === AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND ? { mutationCommitState: 'commit_unknown', atomic: true } : { mutationCommitState: 'commit_unknown', uploadCommitState: 'commit_unknown' }), operationId: action.operationId, libraryId: action.libraryId } };
      const changed = await run(database, `
        UPDATE agent_tool_runs
        SET status = 'interrupted', result_json = ?, revision = revision + 1, finished_at = ?
        WHERE id = ? AND status = 'running' AND approval_status = 'approved'
      `, [JSON.stringify(result), recoveredAt, row.id]);
      if (changed.changes) renameRuns.set(row.run_id, 'commit_unknown');
    }
    for (const [runId, state] of renameRuns) {
      await run(database, `
        UPDATE agent_runs
        SET status = 'interrupted', current_step = ?, error = ?,
          revision = revision + 1, updated_at = ?, finished_at = ?
        WHERE id = ? AND status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
      `, [outputRuns.has(runId) ? state === 'committed' ? '文件已保存，任务已中断' : '文件保存结果待核对' : state === 'committed' ? '改名已提交，任务已中断' : '重命名结果待核对',
        outputRuns.has(runId) ? state === 'committed' ? '文件已保存，请查看现有回执继续未完成步骤，勿重复创建。' : '应用退出时文件可能已经保存，请先查询回执，勿直接重复创建。' : state === 'committed' ? '改名已提交，请查看现有回执继续未完成步骤，勿重复改名。'
          : '应用退出时重命名可能已经提交，请先按操作ID核对结果，勿直接重新发送上一条消息或重复提交。',
        recoveredAt, recoveredAt, runId]);
    }
    await run(database, `
      UPDATE agent_messages
      SET
        assistant_phase = 'unknown',
        assistant_status = 'interrupted',
        revision = revision + 1,
        updated_at = ?,
        finished_at = ?
      WHERE role = 'assistant'
        AND assistant_status = 'streaming'
    `, [recoveredAt, recoveredAt]);
    await run(database, `
      UPDATE agent_runs
      SET
        status = 'interrupted',
        current_step = '上次运行已中断',
        error = '应用退出时任务仍在运行，可重新发送上一条消息',
        revision = revision + 1,
        updated_at = ?,
        finished_at = ?
      WHERE status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
    `, [recoveredAt, recoveredAt]);
    await run(database, `
      UPDATE agent_tool_runs
      SET
        status = 'interrupted',
        result_json = ?,
        approval_status = CASE
          WHEN approval_status = 'pending' THEN 'interrupted'
          ELSE approval_status
        END,
        approval_decided_at = CASE
          WHEN approval_status = 'pending' THEN ?
          ELSE approval_decided_at
        END,
        interaction_status = CASE
          WHEN interaction_status = 'pending' THEN 'interrupted'
          ELSE interaction_status
        END,
        interaction_decided_at = CASE
          WHEN interaction_status = 'pending' THEN ?
          ELSE interaction_decided_at
        END,
        revision = revision + 1,
        finished_at = ?
      WHERE status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
    `, [
      JSON.stringify({ message: '应用退出时 Agent Tool 仍在运行', ok: false }),
      recoveredAt,
      recoveredAt,
      recoveredAt,
    ]);
    await run(database, `
      UPDATE agent_context_checkpoints
      SET status = 'interrupted', finished_at = ?
      WHERE status = 'started'
    `, [recoveredAt]);
    await exec(database, 'COMMIT;');
  } catch (error) {
    await exec(database, 'ROLLBACK;').catch(() => undefined);
    throw error;
  }
}

export async function initializeAgentSessionDatabaseSchema(
  database: sqlite3.Database,
  options: { manageTransactions?: boolean } = {},
): Promise<void> {
  const manageTransactions = options.manageTransactions !== false;
  const versionRow = await get<{ user_version: number }>(database, 'PRAGMA user_version');
  let schemaVersion = Number(versionRow?.user_version || 0);
  if (schemaVersion === INTERMEDIATE_APPROVAL_SCHEMA_VERSION) {
    if (!(await isKnownIntermediateApprovalSchema(database))) {
      throw new Error(`Agent 会话数据库版本过新且结构无法识别：${schemaVersion}`);
    }
    await exec(database, `PRAGMA user_version = ${AGENT_SESSION_SCHEMA_VERSION}`);
    schemaVersion = AGENT_SESSION_SCHEMA_VERSION;
  }
  if (schemaVersion > AGENT_SESSION_SCHEMA_VERSION) {
    throw new Error(`Agent 会话数据库版本过新：${schemaVersion}`);
  }

  if (schemaVersion === 0) {
    await exec(database, `
      ${manageTransactions ? 'BEGIN IMMEDIATE;' : ''}

      CREATE TABLE agent_sessions (
        id TEXT PRIMARY KEY,
        backend_scope TEXT NOT NULL,
        account_scope TEXT NOT NULL,
        library_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        context_json TEXT NOT NULL,
        last_message_preview TEXT NOT NULL DEFAULT '',
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX agent_sessions_owner_library_updated_idx
        ON agent_sessions (
          backend_scope,
          account_scope,
          library_id,
          archived_at,
          updated_at DESC,
          id DESC
        );

      CREATE TABLE agent_runs (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
        capability_identity TEXT NOT NULL DEFAULT 'legacy',
        status TEXT NOT NULL,
        user_prompt TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        model TEXT NOT NULL,
        reasoning_effort TEXT NOT NULL,
        requested_reasoning_effort TEXT,
        requested_fast_mode INTEGER,
        fast_mode INTEGER,
        current_step TEXT,
        error TEXT,
        plan_json TEXT,
        context_usage_json TEXT,
        revision INTEGER NOT NULL DEFAULT 1,
        skill_catalog_revision INTEGER NOT NULL DEFAULT 0,
        tool_catalog_revision INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finished_at TEXT
      );

      CREATE INDEX agent_runs_session_created_idx
        ON agent_runs (session_id, created_at DESC);

      CREATE TABLE agent_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
        run_id TEXT REFERENCES agent_runs(id) ON DELETE SET NULL,
        sequence INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tool_call_id TEXT,
        tool_name TEXT,
        assistant_phase TEXT,
        assistant_status TEXT,
        assistant_turn_ordinal INTEGER,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finished_at TEXT,
        UNIQUE (session_id, sequence)
      );

      CREATE INDEX agent_messages_session_sequence_idx
        ON agent_messages (session_id, sequence);

      ${CONTEXT_CHECKPOINT_TABLE_SQL}

      CREATE TABLE agent_tool_runs (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
        call_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        tool_kind TEXT NOT NULL DEFAULT 'business' CHECK (
          tool_kind IN ('business', 'control')
        ),
        input_json TEXT NOT NULL,
        plugin_source_json TEXT,
        result_json TEXT,
        status TEXT NOT NULL,
        permission_behavior TEXT NOT NULL DEFAULT 'allow',
        approval_id TEXT,
        approval_input_hash TEXT,
        approval_preview_json TEXT,
        approval_status TEXT,
        approval_decided_at TEXT,
        progress_json TEXT,
        progress_updated_at TEXT,
        prepared_action_id TEXT,
        prepared_action_json TEXT,
        prepared_snapshot_hash TEXT,
        interaction_id TEXT,
        interaction_request_json TEXT,
        interaction_status TEXT,
        interaction_response_json TEXT,
        interaction_decided_at TEXT,
        ordinal INTEGER NOT NULL DEFAULT 0,
        plan_step_id TEXT,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        finished_at TEXT,
        UNIQUE (run_id, call_id)
      );

      CREATE UNIQUE INDEX agent_tool_runs_approval_idx
        ON agent_tool_runs (approval_id)
        WHERE approval_id IS NOT NULL;

      CREATE UNIQUE INDEX agent_tool_runs_interaction_idx
        ON agent_tool_runs (interaction_id)
        WHERE interaction_id IS NOT NULL;

      CREATE UNIQUE INDEX agent_tool_runs_run_ordinal_idx
        ON agent_tool_runs (run_id, ordinal);

      CREATE UNIQUE INDEX agent_tool_runs_run_plan_step_idx
        ON agent_tool_runs (run_id, plan_step_id)
        WHERE plan_step_id IS NOT NULL;

      CREATE TRIGGER agent_runs_create_user_message
      AFTER INSERT ON agent_runs
      BEGIN
        INSERT INTO agent_messages (
          id, session_id, run_id, sequence, role, content, created_at, updated_at
        )
        SELECT
          NEW.id || ':user',
          NEW.session_id,
          NEW.id,
          COALESCE(MAX(sequence), 0) + 1,
          'user',
          NEW.user_prompt,
          NEW.created_at,
          NEW.created_at
        FROM agent_messages
        WHERE session_id = NEW.session_id;
      END;

      CREATE TRIGGER agent_messages_update_session
      AFTER INSERT ON agent_messages
      BEGIN
        UPDATE agent_sessions
        SET
          last_message_preview = substr(replace(replace(NEW.content, char(10), ' '), char(13), ' '), 1, 180),
          updated_at = NEW.created_at
        WHERE id = NEW.session_id;
      END;

      PRAGMA user_version = ${AGENT_SESSION_SCHEMA_VERSION};
      ${manageTransactions ? 'COMMIT;' : ''}
    `);
  } else if (schemaVersion === 1) {
    await exec(database, `
      ${manageTransactions ? 'BEGIN IMMEDIATE;' : ''}
      ALTER TABLE agent_sessions
        ADD COLUMN backend_scope TEXT NOT NULL DEFAULT 'legacy';
      ALTER TABLE agent_sessions
        ADD COLUMN account_scope TEXT NOT NULL DEFAULT 'legacy';
      DROP INDEX IF EXISTS agent_sessions_library_updated_idx;
      CREATE INDEX agent_sessions_owner_library_updated_idx
        ON agent_sessions (
          backend_scope,
          account_scope,
          library_id,
          archived_at,
          updated_at DESC,
          id DESC
        );
      PRAGMA user_version = ${AGENT_SESSION_SCHEMA_VERSION};
      ${manageTransactions ? 'COMMIT;' : ''}
    `);
  }

  await ensureRunColumns(database);
  await ensureSessionOrganizationSchema(database);
  await ensureMessageAssistantSchema(database, manageTransactions);
  await ensureToolRunColumns(database);
  await ensureToolPluginSourceTriggers(database);
  await ensureToolPreparationTriggers(database, manageTransactions);
  await ensureRunPlanTriggers(database, manageTransactions);
  await ensureRunFinalizationTriggers(database, manageTransactions);
  await ensureContextCheckpointSchema(database, manageTransactions);

}

export async function createSQLiteAgentSessionStore(
  databasePath: string,
): Promise<AgentSessionStore> {
  if (databasePath !== ':memory:') {
    await mkdir(path.dirname(databasePath), { recursive: true });
  }
  const database = await openDatabase(databasePath);
  try {
    await configureDatabaseConnection(database);
    if (databasePath === ':memory:') {
      await initializeAgentSessionDatabaseSchema(database);
    } else {
      await agentDatabaseSchemaCoordinator.ensureReady(
        databasePath,
        'session',
        () => initializeAgentSessionDatabaseSchema(database),
        database,
      );
    }
    await recoverInterruptedState(database);
  } catch (error) {
    await close(database).catch(() => undefined);
    throw error;
  }

  let assistantMutationTail = Promise.resolve();

  function queueAssistantMutation<T>(operation: () => Promise<T>): Promise<T> {
    const next = assistantMutationTail.then(operation);
    assistantMutationTail = next.then(() => undefined, () => undefined);
    return next;
  }

  function runAssistantTransaction<T>(operation: () => Promise<T>): Promise<T> {
    return queueAssistantMutation(async () => {
      await exec(database, 'BEGIN IMMEDIATE;');
      try {
        const value = await operation();
        await exec(database, 'COMMIT;');
        return value;
      } catch (error) {
        await exec(database, 'ROLLBACK;').catch(() => undefined);
        throw error;
      }
    });
  }

  async function readSummary(
    sessionId: string,
    ownerScope: AgentOwnerScope,
    libraryId: number,
    includeArchived = false,
  ): Promise<AgentSessionSummary | null> {
    const scope = normalizeAgentOwnerScope(ownerScope);
    const row = await get<SessionRow>(database, `${SESSION_SELECT}
      WHERE sessions.id = ?
        AND sessions.backend_scope = ?
        AND sessions.account_scope = ?
        AND sessions.library_id = ?
        AND (? = 1 OR sessions.archived_at IS NULL)
      GROUP BY sessions.id
    `, [
      sessionId,
      scope.backendScope,
      scope.accountScope,
      normalizeLibraryId(libraryId),
      includeArchived ? 1 : 0,
    ]);
    return row ? toSessionSummary(row) : null;
  }

  async function readGroup(owner: AgentOwnerScope, libraryId: number, id: string) {
    const scope = normalizeAgentOwnerScope(owner);
    const row = await get<GroupRow>(database, `${GROUP_SELECT} WHERE groups.id = ? AND groups.backend_scope = ?
      AND groups.account_scope = ? AND groups.library_id = ? GROUP BY groups.id`,
    [id, scope.backendScope, scope.accountScope, normalizeLibraryId(libraryId)]);
    return row ? toGroup(row) : null;
  }

  async function readRun(runId: string): Promise<AgentRunSnapshot> {
    const row = await get<RunRow>(database, `
      SELECT
        id,
        session_id,
        resumes_run_id,
        library_access_json,
        capability_identity,
        status,
        user_prompt,
        profile_id,
        model,
        reasoning_effort,
        requested_reasoning_effort,
        requested_fast_mode,
        fast_mode,
        skill_catalog_revision,
        tool_catalog_revision,
        plan_json,
        revision,
        context_usage_json,
        current_step,
        error,
        created_at,
        updated_at,
        finished_at
      FROM agent_runs
      WHERE id = ?
    `, [runId]);
    if (!row) throw new Error('Agent 运行记录不存在');
    return toRunSnapshot(row);
  }

  async function readAssistantItem(id: string): Promise<AgentAssistantItemSnapshot> {
    const row = await get<MessageRow>(database, `
      SELECT ${MESSAGE_SELECT_COLUMNS}
      FROM agent_messages
      WHERE id = ?
    `, [id]);
    if (!row) throw new Error('Agent assistant item 不存在');
    const message = toMessage(row);
    if (message.role !== 'assistant') {
      throw new Error('Agent message 不是 assistant item');
    }
    return message;
  }

  async function readToolActivity(id: string): Promise<AgentToolActivitySnapshot> {
    const row = await get<ToolActivityRow>(database, `
      SELECT
        tools.id,
        tools.call_id,
        tools.tool_name,
        tools.plugin_source_json,
        tools.input_json,
        tools.result_json,
        tools.status,
        tools.permission_behavior,
        tools.approval_id,
        tools.approval_preview_json,
        tools.approval_status,
        tools.approval_decided_at,
        tools.progress_json,
        tools.progress_updated_at,
        tools.prepared_action_id,
        tools.prepared_action_json,
        tools.prepared_snapshot_hash,
        tools.interaction_id,
        tools.interaction_request_json,
        tools.interaction_status,
        tools.interaction_response_json,
        tools.interaction_decided_at,
        tools.ordinal,
        tools.plan_step_id,
        tools.revision,
        tools.created_at,
        tools.finished_at,
        tools.run_id,
        runs.session_id
      FROM agent_tool_runs AS tools
      JOIN agent_runs AS runs ON runs.id = tools.run_id
      WHERE tools.id = ?
    `, [id]);
    if (!row) throw new Error('Agent Tool 运行记录不存在');
    return toToolActivity(row);
  }

  async function readContextCheckpoint(id: string): Promise<AgentContextCheckpoint> {
    const row = await get<ContextCheckpointRow>(database, `${CONTEXT_CHECKPOINT_SELECT}
      WHERE checkpoint.id = ?
    `, [id]);
    const checkpoint = row ? toContextCheckpoint(row) : null;
    if (!checkpoint) throw new Error('Agent 上下文 checkpoint 不存在或数据无效');
    return checkpoint;
  }

  return {
    async appendMessage(message) {
      await run(database, `
        INSERT INTO agent_messages (
          id, session_id, run_id, sequence, role, content, tool_call_id, tool_name,
          created_at, updated_at
        )
        SELECT ?, ?, ?, COALESCE(MAX(sequence), 0) + 1, ?, ?, ?, ?, ?, ?
        FROM agent_messages
        WHERE session_id = ?
      `, [
        message.id,
        message.sessionId,
        message.runId || null,
        message.role,
        message.content,
        message.toolCallId || null,
        message.toolName || null,
        message.createdAt,
        message.createdAt,
        message.sessionId,
      ]);
    },

    async beginContextCheckpoint(input) {
      const checkpointId = normalizeContextCheckpointText(
        input.id,
        'ID',
        MAX_CONTEXT_CHECKPOINT_ID_LENGTH,
      );
      const sessionId = normalizeContextCheckpointText(
        input.sessionId,
        'Session ID',
        MAX_CONTEXT_CHECKPOINT_ID_LENGTH,
      );
      const throughMessageId = normalizeContextCheckpointText(
        input.throughMessageId,
        '消息边界',
        MAX_CONTEXT_CHECKPOINT_ID_LENGTH,
      );
      const baseCheckpointId = input.baseCheckpointId === undefined
        ? null
        : normalizeContextCheckpointText(
            input.baseCheckpointId,
            '基础 checkpoint',
            MAX_CONTEXT_CHECKPOINT_ID_LENGTH,
          );
      const profileId = normalizeContextCheckpointText(
        input.profileId,
        'AI 服务配置',
        MAX_CONTEXT_CHECKPOINT_PROFILE_ID_LENGTH,
      );
      const model = normalizeContextCheckpointText(
        input.model,
        '模型',
        MAX_CONTEXT_CHECKPOINT_MODEL_LENGTH,
      );
      const createdAt = normalizeContextCheckpointText(input.now, '创建时间', 100);
      const scope = normalizeAgentOwnerScope(input.ownerScope);
      let result: RunStatementResult;
      try {
        result = await run(database, `
          INSERT INTO agent_context_checkpoints (
            id,
            session_id,
            base_checkpoint_id,
            through_message_id,
            through_sequence,
            status,
            summary_json,
            profile_id,
            model,
            created_at,
            finished_at
          )
          SELECT
            ?,
            sessions.id,
            ?,
            messages.id,
            messages.sequence,
            'started',
            NULL,
            ?,
            ?,
            ?,
            NULL
          FROM agent_sessions AS sessions
          JOIN agent_messages AS messages
            ON messages.session_id = sessions.id
          WHERE sessions.id = ?
            AND sessions.backend_scope = ?
            AND sessions.account_scope = ?
            AND sessions.library_id = ?
            AND sessions.archived_at IS NULL
            AND messages.id = ?
        `, [
          checkpointId,
          baseCheckpointId,
          profileId,
          model,
          createdAt,
          sessionId,
          scope.backendScope,
          scope.accountScope,
          normalizeLibraryId(input.libraryId),
          throughMessageId,
        ]);
      } catch (error) {
        if (String(error).includes('agent_context_checkpoints.session_id')) {
          throw new Error('Agent 上下文 checkpoint 已有压缩任务正在进行');
        }
        throw error;
      }
      if (result.changes === 0) {
        throw new Error('Agent 上下文 checkpoint 的会话或消息边界无效');
      }
      return readContextCheckpoint(checkpointId);
    },

    async close() {
      await assistantMutationTail;
      await close(database);
    },

    async completeContextCheckpoint(id, summary, now) {
      const checkpointId = normalizeContextCheckpointText(
        id,
        'ID',
        MAX_CONTEXT_CHECKPOINT_ID_LENGTH,
      );
      const summaryJson = serializeContextCheckpointSummary(summary);
      const finishedAt = normalizeContextCheckpointText(now, '完成时间', 100);
      const result = await run(database, `
        UPDATE agent_context_checkpoints
        SET status = 'completed', summary_json = ?, finished_at = ?
        WHERE id = ? AND status = 'started'
      `, [summaryJson, finishedAt, checkpointId]);
      if (result.changes === 0) {
        throw new Error('Agent 上下文 checkpoint 不存在或已经结束');
      }
      return readContextCheckpoint(checkpointId);
    },

    async reconcilePluginToolRun(input) {
      const owner = normalizeAgentOwnerScope(input.ownerScope);
      const libraryId = normalizeLibraryId(input.libraryId);
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1 || typeof input.checkedAt !== 'string'
        || input.checkedAt.length > 100 || !Number.isFinite(Date.parse(input.checkedAt))) throw new Error('回执核对参数无效');
      const authorized = await get<{ id: string }>(database, `SELECT tools.id FROM agent_tool_runs AS tools
        JOIN agent_runs AS runs ON runs.id = tools.run_id JOIN agent_sessions AS sessions ON sessions.id = runs.session_id
        WHERE tools.id = ? AND sessions.id = ? AND sessions.library_id = ? AND sessions.backend_scope = ? AND sessions.account_scope = ?`,
      [input.toolRunId, input.sessionId, libraryId, owner.backendScope, owner.accountScope]);
      if (!authorized) throw new Error('回执核对记录不属于当前账号或资料库');
      const current = await readToolActivity(input.toolRunId);
      const action = current.preparation?.action; const source = current.pluginSource;
      if (!source || !action || (action.kind !== 'plugin.rename' && action.kind !== 'plugin.file-output') || action.libraryId !== libraryId
        || source.toolId !== current.call.name || action.pluginId !== source.pluginId || action.pluginVersion !== source.pluginVersion
        || action.packageFingerprint !== source.packageFingerprint || action.operationId !== input.operationId
        || current.approval?.status !== 'approved' || !['completed', 'failed', 'cancelled', 'interrupted'].includes(current.status)) throw new Error('回执核对缺少已批准的插件操作');
      if (current.revision !== input.expectedRevision) throw new Error('回执核对记录版本已变化，请刷新后重试');
      const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
      const stateKey = action.kind === 'plugin.rename' ? 'mutationCommitState' : 'uploadCommitState';
      const previous = record(current.result?.data);
      if (previous[stateKey] === 'committed' && current.result?.ok === true) return current;
      if (previous[stateKey] === 'uncommitted') throw new Error('该操作已有明确未提交回执');
      const result = sanitizeAgentSensitiveValue(input.result) as AgentToolResult;
      const data = record(result?.data); const state = data[stateKey];
      if (typeof result?.ok !== 'boolean' || typeof state !== 'string' || !['committed', 'uncommitted', 'commit_unknown'].includes(state)
        || result.ok !== (state === 'committed') || data.operationId !== action.operationId || data.libraryId !== libraryId
        || (action.kind === 'plugin.file-output' && data.mutationCommitState !== state)) throw new Error('回执核对结果无效');
      if (state === 'committed') {
        if (action.kind === 'plugin.rename') {
          const items = data.items; const seen = new Set<number>();
          if (!Array.isArray(items) || items.length !== action.items.length || items.some(raw => {
            const item = record(raw); const approved = action.items.find(value => value.nodeId === item.nodeId);
            if (!approved || seen.has(approved.nodeId) || item.parentId !== approved.parentId || typeof item.name !== 'string' || typeof item.ext !== 'string'
              || item.name + (item.ext ? `.${item.ext}` : '') !== approved.newName) return true;
            seen.add(approved.nodeId); return false;
          })) throw new Error('改名回执目标与批准不匹配');
        } else {
          const destination = record(data.destination);
          if (destination.kind !== 'library' || !Number.isSafeInteger(destination.nodeId) || Number(destination.nodeId) <= 0
            || destination.nodeId === action.sourceNodeId
            || destination.parentId !== action.parentId || data.fileName !== action.fileName || data.sizeBytes !== action.sizeBytes
            || data.sha256 !== action.sha256) throw new Error('文件产物回执与批准不匹配');
        }
      }
      const priorTrace = record(previous.reconciliation);
      const checks = Array.isArray(priorTrace.checks) ? priorTrace.checks.slice(-7) : [];
      const settled: AgentToolResult = { ...result, data: { ...data, reconciliation: {
        originalResult: priorTrace.originalResult ?? current.result ?? { ok: false }, originalStatus: priorTrace.originalStatus ?? current.status,
        checks: [...checks, { checkedAt: input.checkedAt, state }],
      } } };
      const serialized = JSON.stringify(settled);
      if (Buffer.byteLength(serialized) > 200_000) throw new Error('回执核对记录超限');
      const update = await run(database, `UPDATE agent_tool_runs SET result_json = ?, status = ?, revision = revision + 1
        WHERE id = ? AND revision = ? AND status IN ('completed', 'failed', 'cancelled', 'interrupted')
        AND EXISTS (SELECT 1 FROM agent_runs AS runs JOIN agent_sessions AS sessions ON sessions.id = runs.session_id
          WHERE runs.id = agent_tool_runs.run_id AND sessions.id = ? AND sessions.library_id = ? AND sessions.backend_scope = ? AND sessions.account_scope = ?)`,
      [serialized, result.ok ? 'completed' : current.status, input.toolRunId, input.expectedRevision, input.sessionId, libraryId, owner.backendScope, owner.accountScope]);
      if (!update.changes) throw new Error('回执核对记录版本已变化，请刷新后重试');
      return readToolActivity(input.toolRunId);
    },

    async completeToolRun(id, result, now, status) {
      const finalStatus = status || (result.ok ? 'completed' : 'failed');
      const unresolvedStatus = finalStatus === 'cancelled' ? 'cancelled' : 'interrupted';
      const update = await run(database, `
        UPDATE agent_tool_runs
        SET
          result_json = ?,
          status = ?,
          approval_status = CASE
            WHEN approval_status = 'pending' THEN ?
            ELSE approval_status
          END,
          approval_decided_at = CASE
            WHEN approval_status = 'pending' THEN ?
            ELSE approval_decided_at
          END,
          interaction_status = CASE
            WHEN interaction_status = 'pending' THEN ?
            ELSE interaction_status
          END,
          interaction_decided_at = CASE
            WHEN interaction_status = 'pending' THEN ?
            ELSE interaction_decided_at
          END,
          revision = revision + 1,
          finished_at = ?
        WHERE id = ?
          AND (
            status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
            OR (status = ? AND result_json IS NULL)
          )
      `, [
        JSON.stringify(result),
        finalStatus,
        unresolvedStatus,
        now,
        unresolvedStatus,
        now,
        now,
        id,
        finalStatus,
      ]);
      if (update.changes === 0) throw new Error('Agent Tool 运行记录不存在或已经结束');
      return readToolActivity(id);
    },

    async completeToolPreparation(input) {
      const awaitingApproval = input.permissionBehavior === 'ask';
      const preparedAction = normalizeAgentPreparedActionPublicForMain(input.action);
      const result = await run(database, `
        UPDATE agent_tool_runs
        SET
          permission_behavior = ?,
          prepared_action_id = ?,
          prepared_action_json = ?,
          prepared_snapshot_hash = ?,
          approval_id = ?,
          approval_input_hash = ?,
          approval_preview_json = ?,
          approval_status = ?,
          revision = revision + 1,
          status = ?
        WHERE id = ?
          AND status = 'preparing'
          AND prepared_action_id IS NULL
          AND approval_id IS NULL
      `, [
        input.permissionBehavior,
        input.preparedActionId,
        JSON.stringify(preparedAction),
        input.snapshotHash,
        awaitingApproval ? input.approvalId : null,
        input.approvalInputHash,
        JSON.stringify(input.approvalPreview),
        awaitingApproval ? 'pending' : null,
        awaitingApproval ? 'awaiting_approval' : 'running',
        input.id,
      ]);
      if (result.changes === 0) throw new Error('Agent Tool 准备结果无法提交');
      return readToolActivity(input.id);
    },

    async createRun(input) {
      if ([input.fastMode, input.requestedFastMode].some(value => value !== undefined && typeof value !== 'boolean')) {
        throw new Error('Agent Fast 模式无效');
      }
      if (input.requestedReasoningEffort !== undefined && !isAIServiceReasoningEffort(input.requestedReasoningEffort)) {
        throw new Error('Agent 请求推理档位无效');
      }
      await run(database, `
        INSERT INTO agent_runs (
          id, session_id, capability_identity, status, user_prompt, profile_id, model,
          reasoning_effort, requested_reasoning_effort, requested_fast_mode, fast_mode, skill_catalog_revision, tool_catalog_revision,
          current_step, created_at, updated_at, attachments_json, resumes_run_id, library_access_json
        ) VALUES (?, ?, ?, 'running', ?, ?, ?, ?, ?, ?, ?, ?, ?, '请求 AI 服务', ?, ?, ?, ?, ?)
      `, [
        input.id,
        input.sessionId,
        normalizeRunCapabilityIdentity(input.capabilityIdentity),
        input.userPrompt,
        input.profileId,
        input.model,
        input.reasoningEffort,
        input.requestedReasoningEffort ?? null,
        input.requestedFastMode === undefined ? null : Number(input.requestedFastMode),
        input.fastMode === undefined ? null : Number(input.fastMode),
        normalizeCatalogRevision(input.skillCatalogRevision),
        normalizeCatalogRevision(input.toolCatalogRevision),
        input.now,
        input.now,
        input.attachments?.length ? JSON.stringify(input.attachments) : null,
        input.resumesRunId || null,
        input.libraryAccess ? JSON.stringify(input.libraryAccess) : null,
      ]);
      return readRun(input.id);
    },

    async listGroups(owner, libraryId) {
      const scope = normalizeAgentOwnerScope(owner);
      const id = normalizeLibraryId(libraryId);
      const rows = await all<GroupRow>(database, `${GROUP_SELECT} WHERE groups.backend_scope = ?
        AND groups.account_scope = ? AND groups.library_id = ? GROUP BY groups.id ORDER BY groups.created_at, groups.id`,
      [scope.backendScope, scope.accountScope, id]);
      const totals = await get<{ total: number; ungrouped: number; archived: number }>(database, `SELECT
        COALESCE(SUM(archived_at IS NULL), 0) AS total,
        COALESCE(SUM(archived_at IS NULL AND group_id IS NULL), 0) AS ungrouped,
        COALESCE(SUM(archived_at IS NOT NULL), 0) AS archived
        FROM agent_sessions WHERE backend_scope = ? AND account_scope = ? AND library_id = ?`,
      [scope.backendScope, scope.accountScope, id]);
      return { groups: rows.map(toGroup), total: Number(totals?.total || 0),
        ungroupedCount: Number(totals?.ungrouped || 0), archivedCount: Number(totals?.archived || 0) };
    },

    getGroup: readGroup,

    async saveGroup(owner, libraryId, rawInput, now) {
      const scope = normalizeAgentOwnerScope(owner);
      const id = normalizeLibraryId(libraryId);
      const input = normalizeAgentSessionGroupInput(rawInput);
      const groupId = input.id || randomUUID();
      const directories = JSON.stringify(input.directories);
      try {
        if (input.id) {
          const result = await run(database, `UPDATE agent_session_groups SET name = ?, name_key = ?,
            policy_revision = policy_revision + CASE WHEN directories_json <> ? OR access <> ? THEN 1 ELSE 0 END,
            directories_json = ?, access = ?, revision = revision + 1, updated_at = ?
            WHERE id = ? AND backend_scope = ? AND account_scope = ? AND library_id = ? AND revision = ?`,
          [input.name, input.name.normalize('NFKC').toLowerCase(), directories, input.access, directories, input.access,
            now, groupId, scope.backendScope, scope.accountScope, id, input.revision]);
          if (!result.changes) throw new Error('会话组已变化或不存在，请刷新后重试');
        } else {
          const result = await run(database, `INSERT INTO agent_session_groups
            (id, backend_scope, account_scope, library_id, name, name_key, directories_json, access, created_at, updated_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE
            (SELECT COUNT(*) FROM agent_session_groups WHERE backend_scope = ? AND account_scope = ? AND library_id = ?) < 100`,
          [groupId, scope.backendScope, scope.accountScope, id, input.name, input.name.normalize('NFKC').toLowerCase(),
            directories, input.access, now, now, scope.backendScope, scope.accountScope, id]);
          if (!result.changes) throw new Error('当前资料库最多创建100个会话组');
        }
      } catch (error) {
        if (String(error).includes('UNIQUE')) throw new Error('当前资料库已存在同名会话组');
        throw error;
      }
      const group = await readGroup(scope, id, groupId);
      if (!group) throw new Error('会话组不存在');
      return group;
    },

    async deleteGroup(owner, libraryId, id, revision) {
      const scope = normalizeAgentOwnerScope(owner);
      const result = await run(database, `DELETE FROM agent_session_groups WHERE id = ? AND backend_scope = ?
        AND account_scope = ? AND library_id = ? AND revision = ?`,
      [id, scope.backendScope, scope.accountScope, normalizeLibraryId(libraryId), revision]);
      if (!result.changes) throw new Error('会话组已变化或不存在，请刷新后重试');
      return true;
    },

    async organizeSession(sessionId, owner, libraryId, input, now) {
      const scope = normalizeAgentOwnerScope(owner);
      const mode = normalizeAgentSessionPermissionMode(input.permissionMode);
      if (input.groupId !== null && (typeof input.groupId !== 'string' || !input.groupId || input.groupId.length > 200)) throw new Error('会话组无效');
      if (!Number.isSafeInteger(input.revision) || input.revision < 1) throw new Error('会话版本无效');
      const result = await run(database, `UPDATE agent_sessions SET group_id = ?, permission_mode = ?,
        metadata_revision = metadata_revision + 1, updated_at = ?
        WHERE id = ? AND backend_scope = ? AND account_scope = ? AND library_id = ? AND archived_at IS NULL AND metadata_revision = ?`,
      [input.groupId, mode, now, sessionId, scope.backendScope, scope.accountScope, normalizeLibraryId(libraryId), input.revision]);
      if (!result.changes) throw new Error('会话已变化、归档或不存在，请刷新后重试');
      return (await readSummary(sessionId, scope, libraryId))!;
    },

    async archiveSession(sessionId, owner, libraryId, archived, revision, now) {
      const scope = normalizeAgentOwnerScope(owner);
      if (typeof archived !== 'boolean' || !Number.isSafeInteger(revision) || revision < 1) throw new Error('归档参数无效');
      const result = await run(database, `UPDATE agent_sessions SET archived_at = ?, updated_at = ?, metadata_revision = metadata_revision + 1
        WHERE id = ? AND backend_scope = ? AND account_scope = ? AND library_id = ? AND metadata_revision = ?`,
      [archived ? now : null, now, sessionId, scope.backendScope, scope.accountScope, normalizeLibraryId(libraryId), revision]);
      if (!result.changes) throw new Error('会话已变化或不存在，请刷新后重试');
      return (await readSummary(sessionId, scope, libraryId, true))!;
    },

    async createSession(input) {
      const libraryId = normalizeLibraryId(input.appContext.libraryId);
      const ownerScope = normalizeAgentOwnerScope(input.ownerScope);
      await run(database, `
        INSERT INTO agent_sessions (
          id, backend_scope, account_scope, library_id, title, context_json, created_at, updated_at, group_id, permission_mode
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        input.id,
        ownerScope.backendScope,
        ownerScope.accountScope,
        libraryId,
        normalizeSessionTitle(input.title),
        JSON.stringify(input.appContext),
        input.now,
        input.now,
        input.groupId || null,
        normalizeAgentSessionPermissionMode(input.permissionMode || 'ask'),
      ]);
      const created = await readSummary(input.id, ownerScope, libraryId);
      if (!created) throw new Error('Agent 会话创建失败');
      return { ...created, messages: [], runs: [], toolActivities: [] };
    },

    async createToolRun(input) {
      const pluginSource = input.pluginSource === undefined ? undefined
        : normalizeAgentPluginToolSource(input.pluginSource, input.toolName);
      if (pluginSource && input.toolKind && input.toolKind !== 'business') {
        throw new Error('Agent Tool 插件来源只能用于业务工具');
      }
      const result = await run(database, `
        WITH target_run AS (
          SELECT
            runs.id,
            runs.plan_json,
            COALESCE((
              SELECT MAX(existing.ordinal)
              FROM agent_tool_runs AS existing
              WHERE existing.run_id = runs.id
            ), 0) + 1 AS next_tool_ordinal,
            COALESCE((
              SELECT MAX(CAST(json_extract(linked_step.value, '$.ordinal') AS INTEGER))
              FROM agent_tool_runs AS linked_tool
              JOIN json_each(runs.plan_json, '$.steps') AS linked_step
                ON json_extract(linked_step.value, '$.id') = linked_tool.plan_step_id
              WHERE linked_tool.run_id = runs.id
            ), 0) + 1 AS next_plan_ordinal
          FROM agent_runs AS runs
          WHERE runs.id = ?
        ),
        next_plan_step AS (
          SELECT
            target_run.id AS run_id,
            json_extract(step.value, '$.expectedToolName') AS expected_tool_name,
            json_extract(step.value, '$.id') AS step_id
          FROM target_run
          JOIN json_each(target_run.plan_json, '$.steps') AS step
          WHERE CAST(json_extract(step.value, '$.ordinal') AS INTEGER)
            = target_run.next_plan_ordinal
        )
        INSERT INTO agent_tool_runs (
          id, run_id, call_id, tool_name, tool_kind, input_json, plugin_source_json, status,
          permission_behavior, approval_id, approval_input_hash,
          approval_preview_json, approval_status, ordinal, plan_step_id, created_at
        )
        SELECT
          ?,
          target_run.id,
          ?,
          ?,
          ?,
          ?,
          ?,
          ?,
          ?,
          ?,
          ?,
          ?,
          ?,
          target_run.next_tool_ordinal,
          CASE
            WHEN ? = 'business'
              AND next_plan_step.expected_tool_name = ?
              THEN next_plan_step.step_id
            ELSE NULL
          END,
          ?
        FROM target_run
        LEFT JOIN next_plan_step ON next_plan_step.run_id = target_run.id
      `, [
        input.runId,
        input.id,
        input.callId,
        input.toolName,
        input.toolKind || 'business',
        JSON.stringify(input.input),
        pluginSource ? JSON.stringify(pluginSource) : null,
        input.status,
        input.permissionBehavior,
        input.approvalId || null,
        input.approvalInputHash || null,
        input.approvalPreview ? JSON.stringify(input.approvalPreview) : null,
        input.permissionBehavior === 'ask' ? 'pending' : null,
        input.toolKind || 'business',
        input.toolName,
        input.now,
      ]);
      if (result.changes === 0) throw new Error('Agent 运行记录不存在');
      return readToolActivity(input.id);
    },

    async createToolInteraction(id, interactionId, request) {
      const result = await run(database, `
        UPDATE agent_tool_runs
        SET
          interaction_id = ?,
          interaction_request_json = ?,
          interaction_status = 'pending',
          interaction_response_json = NULL,
          interaction_decided_at = NULL,
          revision = revision + 1,
          status = 'awaiting_interaction'
        WHERE id = ? AND status = 'running' AND interaction_id IS NULL
      `, [interactionId, JSON.stringify(request), id]);
      if (result.changes === 0) throw new Error('Agent Tool 无法进入交互等待状态');
      return readToolActivity(id);
    },

    async deleteSession(sessionId, ownerScope, libraryId, archivedOnly = false) {
      const scope = normalizeAgentOwnerScope(ownerScope);
      const result = await run(database, `
        DELETE FROM agent_sessions
        WHERE id = ? AND backend_scope = ? AND account_scope = ? AND library_id = ?
          AND (? = 0 OR archived_at IS NOT NULL)
      `, [
        sessionId,
        scope.backendScope,
        scope.accountScope,
        normalizeLibraryId(libraryId),
        archivedOnly ? 1 : 0,
      ]);
      return result.changes > 0;
    },

    async failContextCheckpoint(id, now, status = 'failed') {
      const checkpointId = normalizeContextCheckpointText(
        id,
        'ID',
        MAX_CONTEXT_CHECKPOINT_ID_LENGTH,
      );
      const finishedAt = normalizeContextCheckpointText(now, '完成时间', 100);
      if (status !== 'failed' && status !== 'interrupted') {
        throw new Error('Agent 上下文 checkpoint 终态无效');
      }
      const result = await run(database, `
        UPDATE agent_context_checkpoints
        SET status = ?, summary_json = NULL, finished_at = ?
        WHERE id = ? AND status = 'started'
      `, [status, finishedAt, checkpointId]);
      if (result.changes === 0) {
        throw new Error('Agent 上下文 checkpoint 不存在或已经结束');
      }
      return readContextCheckpoint(checkpointId);
    },

    async finishAssistantCommentary(input) {
      const id = normalizeAssistantItemId(input.id);
      const expectedRevision = normalizeAssistantItemRevision(input.expectedRevision);
      const content = String(input.content ?? '');
      const finishedAt = normalizeAssistantItemTime(input.now);
      return queueAssistantMutation(async () => {
        const result = await run(database, `
          UPDATE agent_messages
          SET
            content = ?,
            assistant_phase = 'commentary',
            assistant_status = 'completed',
            revision = revision + 1,
            updated_at = ?,
            finished_at = ?
          WHERE id = ?
            AND role = 'assistant'
            AND assistant_phase = 'unknown'
            AND assistant_status = 'streaming'
            AND revision = ?
            AND length(?) >= length(content)
            AND substr(?, 1, length(content)) = content
        `, [
          content,
          finishedAt,
          finishedAt,
          id,
          expectedRevision,
          content,
          content,
        ]);
        if (result.changes === 0) {
          throw new Error(
            'Agent assistant commentary 不存在、已结束、revision 已过期或内容不是追加快照',
          );
        }
        return readAssistantItem(id);
      });
    },

    async finishRunWithAssistantFailure(input) {
      const runId = normalizeAssistantItemId(input.runId);
      const finishedAt = normalizeAssistantItemTime(input.now);
      if (input.status !== 'failed' && input.status !== 'cancelled') {
        throw new Error('Agent Run assistant 失败终态无效');
      }
      const assistantItem = input.assistantItem
        ? {
            content: String(input.assistantItem.content ?? ''),
            expectedRevision: normalizeAssistantItemRevision(
              input.assistantItem.expectedRevision,
            ),
            id: normalizeAssistantItemId(input.assistantItem.id),
          }
        : undefined;
      await runAssistantTransaction(async () => {
        if (assistantItem) {
          const itemResult = await run(database, `
            UPDATE agent_messages
            SET
              content = ?,
              assistant_phase = 'unknown',
              assistant_status = ?,
              revision = revision + 1,
              updated_at = ?,
              finished_at = ?
            WHERE id = ?
              AND run_id = ?
              AND role = 'assistant'
              AND assistant_phase = 'unknown'
              AND assistant_status = 'streaming'
              AND revision = ?
              AND length(?) >= length(content)
              AND substr(?, 1, length(content)) = content
          `, [
            assistantItem.content,
            input.status,
            finishedAt,
            finishedAt,
            assistantItem.id,
            runId,
            assistantItem.expectedRevision,
            assistantItem.content,
            assistantItem.content,
          ]);
          if (itemResult.changes === 0) {
            throw new Error(
              'Agent assistant item 失败收口 CAS 冲突或内容不是追加快照',
            );
          }
        } else {
          const streaming = await get<{ count: number }>(database, `
            SELECT COUNT(*) AS count
            FROM agent_messages
            WHERE run_id = ?
              AND role = 'assistant'
              AND assistant_status = 'streaming'
          `, [runId]);
          if (Number(streaming?.count || 0) > 0) {
            throw new Error('Agent Run 仍有 streaming assistant item，必须一并收口');
          }
        }
        const runResult = await run(database, `
          UPDATE agent_runs
          SET
            status = ?,
            current_step = ?,
            error = ?,
            revision = revision + 1,
            updated_at = ?,
            finished_at = ?
          WHERE id = ?
            AND status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
        `, [
          input.status,
          input.currentStep || (input.status === 'cancelled' ? '已取消' : '执行失败'),
          input.error || null,
          finishedAt,
          finishedAt,
          runId,
        ]);
        if (runResult.changes === 0) {
          throw new Error('Agent 运行记录不存在或已经结束');
        }
      });
      return {
        ...(assistantItem ? { assistantItem: await readAssistantItem(assistantItem.id) } : {}),
        run: await readRun(runId),
      };
    },

    async finishRunWithAssistantFinal(input) {
      const id = normalizeAssistantItemId(input.id);
      const runId = normalizeAssistantItemId(input.runId);
      const expectedRevision = normalizeAssistantItemRevision(input.expectedRevision);
      const content = String(input.content ?? '');
      if (!content.trim()) throw new Error('Agent final assistant item 不能为空');
      const finishedAt = normalizeAssistantItemTime(input.now);
      try {
        await runAssistantTransaction(async () => {
          const itemResult = await run(database, `
          UPDATE agent_messages
          SET
            content = ?,
            assistant_phase = 'final',
            assistant_status = 'completed',
            revision = revision + 1,
            updated_at = ?,
            finished_at = ?
          WHERE id = ?
            AND run_id = ?
            AND role = 'assistant'
            AND assistant_phase = 'unknown'
            AND assistant_status = 'streaming'
            AND revision = ?
            AND length(?) >= length(content)
            AND substr(?, 1, length(content)) = content
        `, [
          content,
          finishedAt,
          finishedAt,
          id,
          runId,
          expectedRevision,
          content,
          content,
        ]);
          if (itemResult.changes === 0) {
            throw new Error(
              'Agent final assistant item CAS 冲突、已经结束或内容不是追加快照',
            );
          }
          const runResult = await run(database, `
          UPDATE agent_runs
          SET
            status = 'completed',
            current_step = ?,
            error = NULL,
            revision = revision + 1,
            updated_at = ?,
            finished_at = ?
          WHERE id = ?
            AND status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
        `, [input.currentStep || '已完成', finishedAt, finishedAt, runId]);
          if (runResult.changes === 0) {
            throw new Error('Agent 运行记录不存在或已经结束');
          }
          const sessionResult = await run(database, `
          UPDATE agent_sessions
          SET
            last_message_preview = substr(
              replace(replace(?, char(10), ' '), char(13), ' '),
              1,
              180
            ),
            updated_at = ?
          WHERE id = (
            SELECT session_id FROM agent_messages WHERE id = ?
          )
        `, [content, finishedAt, id]);
          if (sessionResult.changes === 0) {
            throw new Error('Agent Session final preview 更新失败');
          }
        });
      } catch (error) {
        if (String(error).includes('Agent Run still has unfinished Tool')) {
          throw new Error('Agent Run 仍有未完成 Tool，不能标记为已完成');
        }
        throw error;
      }
      return {
        assistantItem: await readAssistantItem(id),
        run: await readRun(runId),
      };
    },

    async getSession(sessionId, ownerScope, libraryId, includeArchived = false) {
      const summary = await readSummary(sessionId, ownerScope, libraryId, includeArchived);
      if (!summary) return null;
      const rows = await all<MessageRow>(database, `
        SELECT ${MESSAGE_SELECT_COLUMNS}
        FROM agent_messages
        WHERE session_id = ?
        ORDER BY sequence ASC
      `, [sessionId]);
      const runRows = await all<RunRow>(database, `
        SELECT
          id,
          session_id,
          resumes_run_id,
          library_access_json,
          capability_identity,
          status,
          user_prompt,
          profile_id,
          model,
          reasoning_effort,
          requested_reasoning_effort,
          requested_fast_mode,
          fast_mode,
          skill_catalog_revision,
          tool_catalog_revision,
          plan_json,
          revision,
          context_usage_json,
          current_step,
          error,
          created_at,
          updated_at,
          finished_at
        FROM agent_runs
        WHERE session_id = ?
        ORDER BY created_at ASC, rowid ASC
      `, [sessionId]);
      const toolRows = await all<ToolActivityRow>(database, `
        SELECT
          tools.id,
          tools.call_id,
          tools.tool_name,
          tools.plugin_source_json,
          tools.input_json,
          tools.result_json,
          tools.status,
          tools.permission_behavior,
          tools.approval_id,
          tools.approval_preview_json,
          tools.approval_status,
          tools.approval_decided_at,
          tools.progress_json,
          tools.progress_updated_at,
          tools.prepared_action_id,
          tools.prepared_action_json,
          tools.prepared_snapshot_hash,
          tools.interaction_id,
          tools.interaction_request_json,
          tools.interaction_status,
          tools.interaction_response_json,
          tools.interaction_decided_at,
          tools.ordinal,
          tools.plan_step_id,
          tools.revision,
          tools.created_at,
          tools.finished_at,
          tools.run_id,
          runs.session_id
        FROM agent_tool_runs AS tools
        JOIN agent_runs AS runs ON runs.id = tools.run_id
        WHERE runs.session_id = ?
        ORDER BY runs.created_at ASC, runs.rowid ASC, tools.ordinal ASC
      `, [sessionId]);
      return {
        ...summary,
        messages: rows.map(toMessage),
        runs: runRows.map(toRunSnapshot),
        toolActivities: toolRows.map(toToolActivity),
      };
    },

    async readContextCheckpointState(sessionId, ownerScope, libraryId) {
      const summary = await readSummary(sessionId, ownerScope, libraryId);
      if (!summary) return null;

      const completedRows = await all<ContextCheckpointRow>(database, `
        ${CONTEXT_CHECKPOINT_SELECT}
        WHERE checkpoint.session_id = ?
          AND checkpoint.status = 'completed'
        ORDER BY
          checkpoint.through_sequence DESC,
          checkpoint.finished_at DESC,
          checkpoint.rowid DESC
      `, [sessionId]);
      let latestCompleted: AgentContextCheckpoint | undefined;
      let latestCompletedRowId = 0;
      for (const row of completedRows) {
        const candidate = toContextCheckpoint(row);
        if (!candidate) continue;
        latestCompleted = candidate;
        latestCompletedRowId = Number(row.checkpoint_rowid);
        break;
      }
      const failureRow = await get<{ failure_count: number }>(database, `
        SELECT COUNT(*) AS failure_count
        FROM agent_context_checkpoints
        WHERE session_id = ?
          AND status = 'failed'
          AND rowid > ?
      `, [sessionId, latestCompletedRowId]);
      return {
        consecutiveFailureCount: Number(failureRow?.failure_count || 0),
        ...(latestCompleted ? { latestCompleted } : {}),
      };
    },

    async listSessions(ownerScope, libraryId, query = '', cursorInput, filter = {}) {
      const scope = normalizeAgentOwnerScope(ownerScope);
      const normalizedLibraryId = normalizeLibraryId(libraryId);
      const normalizedQuery = String(query || '').trim().slice(0, MAX_SEARCH_LENGTH);
      const searchPattern = `%${escapeLikePattern(normalizedQuery)}%`;
      const cursor = normalizeSessionCursor(cursorInput);
      const archivedClause = filter.archived ? 'IS NOT NULL' : 'IS NULL';
      const hasGroup = Object.prototype.hasOwnProperty.call(filter, 'groupId');
      const groupClause = hasGroup ? 'AND sessions.group_id IS ?' : '';
      const cursorClause = cursor
        ? 'AND (sessions.updated_at < ? OR (sessions.updated_at = ? AND sessions.id < ?))'
        : '';
      const rows = await all<SessionRow>(database, `${SESSION_SELECT}
        WHERE sessions.backend_scope = ?
          AND sessions.account_scope = ?
          AND sessions.library_id = ?
          AND sessions.archived_at ${archivedClause}
          ${groupClause}
          AND (? = '' OR sessions.title LIKE ? ESCAPE '\\' OR sessions.last_message_preview LIKE ? ESCAPE '\\')
          ${cursorClause}
        GROUP BY sessions.id
        ORDER BY sessions.updated_at DESC, sessions.id DESC
        LIMIT ${SESSION_PAGE_SIZE + 1}
      `, [
        scope.backendScope,
        scope.accountScope,
        normalizedLibraryId,
        ...(hasGroup ? [filter.groupId || null] : []),
        normalizedQuery,
        searchPattern,
        searchPattern,
        ...(cursor ? [cursor.updatedAt, cursor.updatedAt, cursor.id] : []),
      ]);
      const totalRow = await get<{ total: number }>(database, `
        SELECT COUNT(*) AS total
        FROM agent_sessions
        WHERE backend_scope = ?
          AND account_scope = ?
          AND library_id = ?
          AND archived_at ${archivedClause}
          ${hasGroup ? 'AND group_id IS ?' : ''}
          AND (? = '' OR title LIKE ? ESCAPE '\\' OR last_message_preview LIKE ? ESCAPE '\\')
      `, [
        scope.backendScope,
        scope.accountScope,
        normalizedLibraryId,
        ...(hasGroup ? [filter.groupId || null] : []),
        normalizedQuery,
        searchPattern,
        searchPattern,
      ]);
      const hasMore = rows.length > SESSION_PAGE_SIZE;
      const sessions = rows.slice(0, SESSION_PAGE_SIZE).map(toSessionSummary);
      const lastSession = sessions.at(-1);
      return {
        ...(hasMore && lastSession
          ? { nextCursor: { id: lastSession.id, updatedAt: lastSession.updatedAt } }
          : {}),
        sessions,
        total: Number(totalRow?.total || 0),
      };
    },

    async setGeneratedSessionTitle(input) {
      const scope = normalizeAgentOwnerScope(input.ownerScope);
      const result = await run(database, `
        UPDATE agent_sessions SET title = ?
        WHERE id = ? AND backend_scope = ? AND account_scope = ? AND library_id = ?
          AND archived_at IS NULL AND title = ? AND updated_at = ?
          AND EXISTS (SELECT 1 FROM agent_runs WHERE id = ? AND session_id = agent_sessions.id AND status = 'completed')
          AND NOT EXISTS (SELECT 1 FROM agent_runs WHERE session_id = agent_sessions.id AND id <> ?)
      `, [normalizeSessionTitle(input.title), input.sessionId, scope.backendScope, scope.accountScope,
        normalizeLibraryId(input.libraryId), input.expectedTitle, input.expectedUpdatedAt, input.runId, input.runId]);
      return result.changes > 0;
    },

    async renameSession(sessionId, ownerScope, libraryId, title, now) {
      const scope = normalizeAgentOwnerScope(ownerScope);
      const result = await run(database, `
        UPDATE agent_sessions
        SET title = ?, updated_at = ?, metadata_revision = metadata_revision + 1
        WHERE id = ?
          AND backend_scope = ?
          AND account_scope = ?
          AND library_id = ?
          AND archived_at IS NULL
      `, [
        normalizeSessionTitle(title),
        now,
        sessionId,
        scope.backendScope,
        scope.accountScope,
        normalizeLibraryId(libraryId),
      ]);
      if (result.changes === 0) throw new Error('Agent 会话不存在');
      const updated = await readSummary(sessionId, scope, libraryId);
      if (!updated) throw new Error('Agent 会话不存在');
      return updated;
    },

    async setRunPlan(runId, plan) {
      const canonicalPlan = parseStoredAgentRunPlan(JSON.stringify(plan));
      if (!canonicalPlan) throw new Error('Agent 计划不能为空');
      const result = await run(database, `
        UPDATE agent_runs
        SET
          plan_json = ?,
          revision = revision + 1,
          updated_at = ?
        WHERE id = ?
          AND plan_json IS NULL
          AND status IN ('preparing', 'running', 'awaiting_approval', 'awaiting_interaction')
          AND NOT EXISTS (
            SELECT 1
            FROM agent_tool_runs
            WHERE run_id = agent_runs.id
              AND tool_kind = 'business'
          )
      `, [JSON.stringify(canonicalPlan), canonicalPlan.createdAt, runId]);
      if (result.changes === 0) {
        throw new Error('Agent 计划只能在活跃 Run 的首个 Tool 前设置一次');
      }
      return readRun(runId);
    },

    async startAssistantItem(input) {
      const id = normalizeAssistantItemId(input.id);
      const runId = normalizeAssistantItemId(input.runId);
      const createdAt = normalizeAssistantItemTime(input.now);
      return queueAssistantMutation(async () => {
        let result: RunStatementResult;
        try {
          result = await run(database, `
            INSERT INTO agent_messages (
              id,
              session_id,
              run_id,
              sequence,
              role,
              content,
              assistant_phase,
              assistant_status,
              assistant_turn_ordinal,
              revision,
              created_at,
              updated_at
            )
            SELECT
              ?,
              target.session_id,
              target.id,
              (
                SELECT COALESCE(MAX(sequence), 0) + 1
                FROM agent_messages
                WHERE session_id = target.session_id
              ),
              'assistant',
              '',
              'unknown',
              'streaming',
              (
                SELECT COALESCE(MAX(assistant_turn_ordinal), 0) + 1
                FROM agent_messages
                WHERE run_id = target.id
                  AND role = 'assistant'
              ),
              1,
              ?,
              ?
            FROM agent_runs AS target
            WHERE target.id = ?
              AND target.status IN (
                'preparing',
                'running',
                'awaiting_approval',
                'awaiting_interaction'
              )
          `, [id, createdAt, createdAt, runId]);
        } catch (error) {
          if (String(error).includes('agent_messages.run_id')) {
            throw new Error('Agent Run 已有 streaming assistant item');
          }
          throw error;
        }
        if (result.changes === 0) {
          throw new Error('Agent 运行记录不存在或已经结束');
        }
        return readAssistantItem(id);
      });
    },

    async replacePendingToolApproval(input) {
      const preparedAction = normalizeAgentPreparedActionPublicForMain(input.action);
      const result = await run(database, `
        UPDATE agent_tool_runs
        SET
          approval_id = ?,
          prepared_action_id = ?,
          prepared_action_json = ?,
          prepared_snapshot_hash = ?,
          approval_input_hash = ?,
          approval_preview_json = ?,
          approval_status = 'pending',
          approval_decided_at = NULL,
          revision = revision + 1,
          status = 'awaiting_approval'
        WHERE approval_id = ?
          AND status = 'awaiting_approval'
          AND approval_status = 'pending'
          AND prepared_action_id = ?
          AND prepared_snapshot_hash = ?
          AND approval_input_hash = ?
      `, [
        input.nextApprovalId,
        input.preparedActionId,
        JSON.stringify(preparedAction),
        input.snapshotHash,
        input.approvalInputHash,
        JSON.stringify(input.approvalPreview),
        input.currentApprovalId,
        input.expectedPreparedActionId,
        input.expectedSnapshotHash,
        input.expectedSnapshotHash,
      ]);
      if (result.changes === 0) {
        throw new Error('Agent pending confirmation has changed');
      }
      const row = await get<{ id: string }>(database, `
        SELECT id FROM agent_tool_runs WHERE approval_id = ?
      `, [input.nextApprovalId]);
      if (!row) throw new Error('Agent Tool 运行记录不存在');
      return readToolActivity(row.id);
    },

    async resolveToolApproval(approvalId, resolution, now, preparation) {
      const approved = resolution === 'approved';
      if (preparation && !approved) {
        throw new Error('只有批准操作可以更新 prepared action');
      }
      const normalizedPreparation = preparation
        ? {
            ...preparation,
            action: normalizeAgentPreparedActionPublicForMain(preparation.action),
          }
        : undefined;
      const result = normalizedPreparation
        ? await run(database, `
          UPDATE agent_tool_runs
          SET
            prepared_action_id = ?,
            prepared_action_json = ?,
            prepared_snapshot_hash = ?,
            approval_input_hash = ?,
            approval_preview_json = ?,
            approval_status = 'approved',
            approval_decided_at = ?,
            revision = revision + 1,
            status = 'running'
          WHERE approval_id = ?
            AND status = 'awaiting_approval'
            AND approval_status = 'pending'
            AND prepared_action_id = ?
            AND prepared_snapshot_hash = ?
            AND approval_input_hash = ?
        `, [
          normalizedPreparation.preparedActionId,
          JSON.stringify(normalizedPreparation.action),
          normalizedPreparation.snapshotHash,
          normalizedPreparation.approvalInputHash,
          JSON.stringify(normalizedPreparation.approvalPreview),
          now,
          approvalId,
          normalizedPreparation.expectedPreparedActionId,
          normalizedPreparation.expectedSnapshotHash,
          normalizedPreparation.expectedSnapshotHash,
        ])
        : await run(database, `
        UPDATE agent_tool_runs
        SET
          approval_status = ?,
          approval_decided_at = ?,
          revision = revision + 1,
          status = ?
        WHERE approval_id = ?
          AND status = 'awaiting_approval'
          AND approval_status = 'pending'
      `, [
        resolution,
        now,
        approved ? 'running' : resolution === 'cancelled' ? 'cancelled' : 'failed',
        approvalId,
      ]);
      if (result.changes === 0) throw new Error('Agent 确认请求不存在或已经处理');
      const row = await get<{ id: string }>(database, `
        SELECT id FROM agent_tool_runs WHERE approval_id = ?
      `, [approvalId]);
      if (!row) throw new Error('Agent Tool 运行记录不存在');
      return readToolActivity(row.id);
    },

    async resolveToolInteraction(interactionId, resolution, response, now) {
      const submitted = resolution === 'submitted';
      if (submitted !== Boolean(response)) {
        throw new Error('Agent 交互回答与处理状态不匹配');
      }
      const result = await run(database, `
        UPDATE agent_tool_runs
        SET
          interaction_status = ?,
          interaction_response_json = ?,
          interaction_decided_at = ?,
          revision = revision + 1,
          status = ?
        WHERE interaction_id = ?
          AND status = 'awaiting_interaction'
          AND interaction_status = 'pending'
      `, [
        resolution,
        response ? JSON.stringify(response) : null,
        now,
        submitted ? 'running' : resolution === 'cancelled' ? 'cancelled' : 'failed',
        interactionId,
      ]);
      if (result.changes === 0) throw new Error('Agent 交互请求不存在或已经处理');
      const row = await get<{ id: string }>(database, `
        SELECT id FROM agent_tool_runs WHERE interaction_id = ?
      `, [interactionId]);
      if (!row) throw new Error('Agent Tool 运行记录不存在');
      return readToolActivity(row.id);
    },

    async updateToolRunProgress(id, progress, updatedAt) {
      const result = await run(database, `
        UPDATE agent_tool_runs
        SET
          progress_json = ?,
          progress_updated_at = ?,
          revision = revision + 1
        WHERE id = ?
          AND status IN ('preparing', 'running', 'awaiting_approval')
      `, [JSON.stringify(progress), updatedAt, id]);
      if (result.changes === 0) throw new Error('Agent Tool 运行记录不存在或已经结束');
      return readToolActivity(id);
    },

    async updateRun(runId, update) {
      const terminal = isTerminalRunStatus(update.status);
      const contextUsage = normalizeAgentContextUsage(update.contextUsage);
      if (update.contextUsage !== undefined && !contextUsage) throw new Error('Agent 上下文用量快照无效');
      try {
        const result = await run(database, `
          UPDATE agent_runs
          SET
            status = ?,
            current_step = ?,
            error = ?,
            revision = revision + 1,
            updated_at = ?,
            finished_at = ?,
            context_usage_json = COALESCE(?, context_usage_json)
          WHERE id = ?
            AND status NOT IN ('completed', 'failed', 'cancelled', 'interrupted')
        `, [
          update.status,
          update.currentStep || null,
          update.error || null,
          update.updatedAt,
          terminal ? update.finishedAt || update.updatedAt : null,
          contextUsage ? JSON.stringify(contextUsage) : null,
          runId,
        ]);
        if (result.changes === 0) {
          throw new Error('Agent 运行记录不存在或已经结束');
        }
      } catch (error) {
        if (String(error).includes('Agent Run still has unfinished Tool')) {
          throw new Error('Agent Run 仍有未完成 Tool，不能标记为已完成');
        }
        throw error;
      }
      return readRun(runId);
    },

    async updateSessionContext(sessionId, ownerScope, libraryId, appContext, now) {
      const scope = normalizeAgentOwnerScope(ownerScope);
      const result = await run(database, `
        UPDATE agent_sessions
        SET context_json = ?, updated_at = ?
        WHERE id = ?
          AND backend_scope = ?
          AND account_scope = ?
          AND library_id = ?
          AND archived_at IS NULL
      `, [
        JSON.stringify(appContext),
        now,
        sessionId,
        scope.backendScope,
        scope.accountScope,
        normalizeLibraryId(libraryId),
      ]);
      if (result.changes === 0) throw new Error('Agent 会话不存在');
    },
  };
}
