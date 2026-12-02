import { TaskList } from './TaskList';
import { NavIcon } from './NavIcon';
import { ModelSettings } from './ModelSettings';
export const taskListModule = { id: 'task-list', name: '任务清单', Icon: NavIcon, Component: TaskList, settings: { Component: ModelSettings } };
