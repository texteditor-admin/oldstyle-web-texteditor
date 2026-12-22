export class SelectionManager {
  private savedRange: Range | null = null;
  private rootElement: HTMLElement;

  constructor(rootElement: HTMLElement) {
    this.rootElement = rootElement;
  }

  save(): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      this.savedRange = null;
      return;
    }
    const range = sel.getRangeAt(0);
    // Only save if inside our root element
    if (this.rootElement.contains(range.commonAncestorContainer)) {
      this.savedRange = range.cloneRange();
    }
  }

  restore(): boolean {
    if (
      !this.savedRange ||
      !this.savedRange.startContainer.isConnected ||
      !this.savedRange.endContainer.isConnected
    ) {
      return false;
    }
    const sel = window.getSelection();
    if (!sel) return false;
    try {
      sel.removeAllRanges();
      sel.addRange(this.savedRange.cloneRange());
      return true;
    } catch {
      return false;
    }
  }

  getRange(): Range | null {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!range.startContainer.isConnected || !this.rootElement.contains(range.commonAncestorContainer)) {
      return null;
    }
    return range;
  }

  private isEditableBlock(el: HTMLElement): boolean {
    if (
      el === this.rootElement ||
      el.classList.contains('rye-page') ||
      el.classList.contains('rye-page-footer-badge') ||
      el.classList.contains('rye-page-break')
    ) {
      return false;
    }

    const lockedAncestor = el.closest('[data-rye-locked="true"]');
    if (lockedAncestor) {
      const ekEditable = el.closest<HTMLElement>('[data-rye-ek-icerik-editable="true"]');
      if (!ekEditable) {
        return false;
      }
      if (el === ekEditable && ekEditable.querySelector('p, div, h1, h2, h3, h4, h5, h6, li, td, th, blockquote')) {
        return false;
      }
    }

    return true;
  }

  getSelectedBlocks(): HTMLElement[] {
    const range = this.getRange() || this.savedRange;
    if (!range) return [];

    const blocks: HTMLElement[] = [];
    const seen = new Set<HTMLElement>();
    const blockTags = ['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'LI', 'TD', 'TH', 'DIV'];
    const nestedContainerTags = new Set(['DIV', 'BLOCKQUOTE', 'LI', 'TD', 'TH']);

    const addWithCanonicalHead = (el: HTMLElement) => {
      const splitOf = el.getAttribute('data-rye-split-of');
      if (splitOf) {
        const head = this.rootElement.querySelector<HTMLElement>(`[data-rye-split-id="${splitOf}"]`);
        if (head && this.isEditableBlock(head) && !seen.has(head)) {
          seen.add(head);
          blocks.push(head);
        }
      }
      if (!seen.has(el)) {
        seen.add(el);
        blocks.push(el);
      }
    };

    // Find closest block to start
    let startEl: HTMLElement | null = range.startContainer instanceof HTMLElement
      ? range.startContainer
      : range.startContainer.parentElement;

    while (startEl && startEl !== this.rootElement) {
      if (blockTags.includes(startEl.tagName) && this.isEditableBlock(startEl)) {
        break;
      }
      startEl = startEl.parentElement;
    }

    if (range.collapsed) {
      if (startEl && this.isEditableBlock(startEl)) {
        addWithCanonicalHead(startEl);
        return blocks;
      }
      return [];
    }

    // Multi-block selection: always walk from rootElement so deeply nested inline spans never hide their parent <p>
    const walker = document.createTreeWalker(
      this.rootElement,
      NodeFilter.SHOW_ELEMENT,
      {
        acceptNode: (node: Node) => {
          const el = node as HTMLElement;
          if (blockTags.includes(el.tagName) && this.isEditableBlock(el)) {
            if (nestedContainerTags.has(el.tagName) && el.querySelector('p, h1, h2, h3, h4, h5, h6, li, td, th')) {
              return NodeFilter.FILTER_SKIP;
            }
            try {
              if (range.intersectsNode(el)) {
                return NodeFilter.FILTER_ACCEPT;
              }
            } catch {}
          }
          return NodeFilter.FILTER_SKIP;
        }
      }
    );

    let currentNode = walker.nextNode();
    while (currentNode) {
      addWithCanonicalHead(currentNode as HTMLElement);
      currentNode = walker.nextNode();
    }

    if (blocks.length === 0 && startEl && this.isEditableBlock(startEl)) {
      addWithCanonicalHead(startEl);
    }

    return blocks;
  }

  getCurrentBlock(): HTMLElement | null {
    const blocks = this.getSelectedBlocks();
    return blocks.length > 0 ? blocks[0] : null;
  }

  getCurrentCell(): HTMLTableCellElement | null {
    const range = this.getRange() || this.savedRange;
    if (!range) return null;
    let node: Node | null = range.startContainer;
    if (node.nodeType === Node.TEXT_NODE) {
      node = node.parentElement;
    }
    while (node && node !== this.rootElement) {
      if (node.nodeName === 'TD' || node.nodeName === 'TH') {
        return node as HTMLTableCellElement;
      }
      node = node.parentElement;
    }
    return null;
  }

  isCollapsed(): boolean {
    const range = this.getRange();
    return !range || range.collapsed;
  }
}
