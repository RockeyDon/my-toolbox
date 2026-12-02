import type { ComponentType } from 'react';
import { taskListModule } from './features/task-list';
import { characterToolsModule } from './features/character-tools';
import { quickCommandsModule } from './features/quick-commands';
import { promptDebugModule } from './features/prompt-debug';
import { agentSearchModule } from './features/agent-search';
import type { SettingsContentProps } from './components/settings/types';

export type ToolModule = { id: string; name: string; Icon: ComponentType; Component: ComponentType<{ active?: boolean }>;
  settings?: { Component: ComponentType<SettingsContentProps> } };

export const modules: ToolModule[] = [characterToolsModule, quickCommandsModule, promptDebugModule, taskListModule, agentSearchModule];
