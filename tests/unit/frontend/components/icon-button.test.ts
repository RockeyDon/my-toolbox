import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Icon } from '../../../../frontend/src/components/Icon';
import { IconButton } from '../../../../frontend/src/components/IconButton';
import { iconPaths } from '../../../../frontend/src/components/icon-paths';

describe('shared icons', () => {
  it('keeps the same geometry at compact and timeline sizes', () => {
    for (const name of ['todo', 'note', 'ask', 'check'] as const) {
      const regular = Icon({ name });
      const timeline = Icon({ name, size: 12 });
      expect(regular.props.viewBox).toBe('0 0 24 24');
      expect(timeline.props.viewBox).toBe(regular.props.viewBox);
      expect(timeline.props.strokeWidth).toBe(regular.props.strokeWidth);
      expect(timeline.props.children).toEqual(regular.props.children);
    }
  });

  it('renders every icon with hidden, non-focusable SVG semantics', () => {
    for (const name of Object.keys(iconPaths) as (keyof typeof iconPaths)[]) {
      const markup = renderToStaticMarkup(createElement(Icon, { name }));
      expect(markup).toContain('aria-hidden="true"');
      expect(markup).toContain('focusable="false"');
      expect(markup).toContain('stroke-width="1.8"');
      expect(markup).toContain('<path');
    }
  });
});

describe('IconButton', () => {
  it('defaults to a non-submit button with a label and tooltip', () => {
    const button = IconButton({ icon: 'copy', label: '复制' });
    expect(button.props.type).toBe('button');
    expect(button.props['aria-label']).toBe('复制');
    expect(button.props.title).toBe('复制');
  });

  it('preserves explicit form, state, and event properties', () => {
    const onClick = () => undefined;
    const button = IconButton({ icon: 'save', label: '保存', type: 'submit', compact: true, primary: true, 'aria-pressed': true, onClick });
    expect(button.props.type).toBe('submit');
    expect(button.props['aria-pressed']).toBe(true);
    expect(button.props.className).toContain('compact');
    expect(button.props.className).toContain('primary');
    expect(button.props.onClick).toBe(onClick);
  });

  it('disables busy actions and retains their accessible names', () => {
    const button = IconButton({ icon: 'save', label: '识别记录', busy: true });
    expect(button.props.disabled).toBe(true);
    expect(button.props['aria-busy']).toBe(true);
    expect(button.props['aria-label']).toBe('识别记录');
    expect(button.props.children.props.name).toBe('loader');
    expect(IconButton({ icon: 'save', label: '保存', disabled: true }).props.disabled).toBe(true);
  });

  it('allows explanatory tooltips without changing action names', () => {
    const markup = renderToStaticMarkup(createElement(IconButton, { icon: 'play', label: '运行', title: '请先配置模型', disabled: true }));
    expect(markup).toContain('title="请先配置模型"');
    expect(markup).toContain('aria-label="运行"');
    expect(markup).toContain('disabled=""');
  });
});
