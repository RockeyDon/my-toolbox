import { closeSearchPanel, findNext, findPrevious, getSearchQuery, replaceAll, replaceNext, search, SearchQuery, setSearchQuery } from '@codemirror/search';
import { EditorView, runScopeHandlers, type Panel, type ViewUpdate } from '@codemirror/view';
import { createIcon } from '../icon-dom';
import type { IconName } from '../icon-paths';

class EditorSearchPanel implements Panel {
  readonly dom = document.createElement('div');
  readonly top = false;
  private query: SearchQuery;
  private readonly searchField: HTMLInputElement;
  private readonly replaceField: HTMLInputElement;
  private readonly options = new Map<'caseSensitive' | 'wholeWord' | 'regexp', HTMLButtonElement>();

  constructor(private readonly view: EditorView) {
    this.query = getSearchQuery(view.state);
    this.dom.className = 'cm-search';
    const searchRow = document.createElement('div');
    searchRow.className = 'cm-search-row';
    this.searchField = this.input('search', '搜索');
    this.searchField.setAttribute('main-field', 'true');
    this.replaceField = this.input('replace', '替换为');
    searchRow.append(this.searchField, this.button('prev', '上一个匹配项', '↑', () => findPrevious(view)),
      this.button('next', '下一个匹配项', '↓', () => findNext(view)));
    const optionDefinitions = [
      ['caseSensitive', '大小写敏感', 'Aa'], ['wholeWord', '整词匹配', 'ab'], ['regexp', '正则表达式', '.*'],
    ] as const;
    for (const [option, label, icon] of optionDefinitions) {
      const button = this.button(option, label, icon, () => {
        button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
        this.commit();
      });
      button.classList.add('cm-search-option');
      this.options.set(option, button);
      searchRow.append(button);
    }
    this.dom.append(searchRow);
    if (!view.state.readOnly) {
      const replaceRow = document.createElement('div');
      replaceRow.className = 'cm-search-row';
      replaceRow.append(this.replaceField, this.button('replace', '替换', '替换', () => replaceNext(view)),
        this.button('replaceAll', '全部替换', '全部替换', () => replaceAll(view)));
      this.dom.append(replaceRow);
    }
    this.dom.append(this.button('close', '关闭搜索', '×', () => closeSearchPanel(view)));
    this.dom.addEventListener('keydown', event => {
      if (runScopeHandlers(view, event, 'search-panel')) event.preventDefault();
      else if (event.key === 'Enter' && !event.isComposing) {
        if (event.target === this.searchField) {
          event.preventDefault();
          (event.shiftKey ? findPrevious : findNext)(view);
        } else if (event.target === this.replaceField) {
          event.preventDefault();
          replaceNext(view);
        }
      }
    });
    this.syncQuery();
  }

  private input(name: string, label: string) {
    const input = document.createElement('input');
    input.name = name;
    input.className = 'cm-textfield';
    input.placeholder = label;
    input.setAttribute('aria-label', label);
    input.setAttribute('form', '');
    input.addEventListener('input', () => this.commit());
    return input;
  }

  private button(name: string, label: string, text: string, action: () => unknown) {
    const button = document.createElement('button');
    button.type = 'button';
    button.name = name;
    const icons: Record<string, IconName> = { prev: 'arrowUp', next: 'arrowDown', close: 'close' };
    const icon = icons[name];
    button.className = icon ? 'ui-icon-button compact' : 'cm-button';
    if (icon) button.append(createIcon(icon));
    else button.textContent = text;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', action);
    return button;
  }

  private commit() {
    const query = new SearchQuery({
      search: this.searchField.value,
      replace: this.replaceField.value,
      literal: this.query.literal,
      caseSensitive: this.options.get('caseSensitive')?.getAttribute('aria-pressed') === 'true',
      wholeWord: this.options.get('wholeWord')?.getAttribute('aria-pressed') === 'true',
      regexp: this.options.get('regexp')?.getAttribute('aria-pressed') === 'true',
    });
    if (!query.eq(this.query)) this.view.dispatch({ effects: setSearchQuery.of(query) });
  }

  private syncQuery() {
    this.searchField.value = this.query.search;
    this.replaceField.value = this.query.replace;
    this.searchField.setAttribute('aria-invalid', String(this.query.search !== '' && !this.query.valid));
    for (const [option, button] of this.options) button.setAttribute('aria-pressed', String(this.query[option]));
  }

  update(update: ViewUpdate) {
    const query = getSearchQuery(update.state);
    if (!query.eq(this.query)) {
      this.query = query;
      this.syncQuery();
    }
  }

  mount() {
    this.searchField.select();
  }
}

export const editorSearch = search({ top: false, createPanel: view => new EditorSearchPanel(view) });
