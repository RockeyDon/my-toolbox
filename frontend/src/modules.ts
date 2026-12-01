import type { ComponentType } from 'react';
import { taskListModule } from './features/task-list';
import { characterToolsModule } from './features/character-tools';
import { quickCommandsModule } from './features/quick-commands';
import { promptDebugModule } from './features/prompt-debug';
import { agentSearchModule } from './features/agent-search';

export type ToolModule = { id: string; name: string; Icon: ComponentType; Component: ComponentType<{ active?: boolean }> };

export const modules: ToolModule[] = [characterToolsModule, quickCommandsModule, promptDebugModule, taskListModule, agentSearchModule];
