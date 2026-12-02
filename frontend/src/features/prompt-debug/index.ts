import { PromptDebug } from './PromptDebug';
import { NavIcon } from './NavIcon';
import { Settings } from './Settings';

export const promptDebugModule = { id: 'prompt-debug', name: 'Prompt调试', Icon: NavIcon, Component: PromptDebug, settings: { Component: Settings } };
