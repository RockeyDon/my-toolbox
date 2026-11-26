import type { ComponentType } from 'react';
import { characterToolsModule } from './features/character-tools';
import { quickCommandsModule } from './features/quick-commands';
import { promptDebugModule } from './features/prompt-debug';

export type ToolModule = { id: string; name: string; Icon: ComponentType; Component: ComponentType };

export const modules: ToolModule[] = [characterToolsModule, quickCommandsModule, promptDebugModule];
