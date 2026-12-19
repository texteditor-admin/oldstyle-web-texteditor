import { LockedTemplateSpec } from './TemplateFrame';

export interface PaginationChangeMeta {
  bottomOverflowed: boolean;
}

export class PaginationManager {
  private editable: HTMLElement;
  private onChange?: (currentPage: number, totalPages: number, meta?: PaginationChangeMeta) => void;
  private maxContentHeightPx: number = 1047; // 297mm - 1.5cm üst - 0.5cm alt ≈ 1047px (96 DPI)
  private isRepaginating: boolean = false;
  private debounceTimer: any = null;
  private templateSpec: LockedTemplateSpec | null = null;
  private bottomOverflowedToNewPage: boolean = false;

  constructor(
    editable: HTMLElement,
    onChange?: (currentPage: number, totalPages: number, meta?: PaginationChangeMeta) => void
  ) {
    this.editable = editable;
    this.onChange = onChange;
    this.measureDimensions();
    this.setupListeners();
  }

  private getEffectivePaddingCss(): string {
    if (this.templateSpec && this.templateSpec.enabled) {
      const o = this.templateSpec.options;
      const top = o.marginTopMm + o.headerHeightMm;
      const bottom = o.marginBottomMm + o.footerHeightMm;
      return `${top}mm ${o.marginRightMm}mm ${bottom}mm ${o.marginLeftMm}mm`;
    }
    return '1.5cm 1.5cm 0.5cm 1.5cm';
  }

  public isLockedNode(el: Element): boolean {
    return (
      el.getAttribute('data-rye-locked') === 'true' ||
      el.classList.contains('rye-page-footer-badge') ||
      el.classList.contains('rye-page-break')
    );
  }

  public setLockedTemplate(spec: LockedTemplateSpec | null): void {
    this.templateSpec = spec;
    const container = this.editable.closest('.rye-container') as HTMLElement | null;

    if (spec && spec.enabled) {
      this.editable.classList.add('rye-template-active');
      const o = spec.options;
      const top = o.marginTopMm + o.headerHeightMm;
      const bottom = o.marginBottomMm + o.footerHeightMm;
      if (container) {
        container.style.setProperty('--rye-tpl-pad-top', `${top}mm`);
        container.style.setProperty('--rye-tpl-pad-right', `${o.marginRightMm}mm`);
        container.style.setProperty('--rye-tpl-pad-bottom', `${bottom}mm`);
        container.style.setProperty('--rye-tpl-pad-left', `${o.marginLeftMm}mm`);
        container.style.setProperty('--rye-tpl-header-top', `${o.marginTopMm}mm`);
        container.style.setProperty('--rye-tpl-header-height', `${o.headerHeightMm}mm`);
        container.style.setProperty('--rye-tpl-footer-height', `${o.footerHeightMm}mm`);
        container.style.setProperty('--rye-tpl-p-indent', o.bodyTextIndent || '0');
        container.style.setProperty('--rye-tpl-p-align', o.bodyTextAlign || 'justify');
        container.style.setProperty('--rye-tpl-line-height', o.bodyLineHeight || '1.25');
        container.style.setProperty('--rye-tpl-para-spacing', o.bodyParaSpacing || '11px');
      }
      this.editable.querySelectorAll('[data-rye-ek-dirty]').forEach(el => el.removeAttribute('data-rye-ek-dirty'));
    } else {
      this.editable.classList.remove('rye-template-active');
      this.bottomOverflowedToNewPage = false;
      this.editable.querySelectorAll('[data-rye-locked="true"]').forEach(el => el.remove());
    }

    this.measureDimensions();
    this.repaginate();
  }

  public getLockedTemplate(): LockedTemplateSpec | null {
    return this.templateSpec;
  }

  public isBottomOverflowed(): boolean {
    return this.bottomOverflowedToNewPage;
  }

  private measureDimensions(): void {
    if (typeof window === 'undefined') return;
    try {
      const probe = document.createElement('div');
      probe.style.position = 'absolute';
      probe.style.visibility = 'hidden';
      probe.style.width = '210mm';
      probe.style.height = '297mm';
      probe.style.padding = this.getEffectivePaddingCss();
      probe.style.boxSizing = 'border-box';
      document.body.appendChild(probe);

      const heightPx = probe.getBoundingClientRect().height;
      const computed = window.getComputedStyle(probe);
      const paddingTop = parseFloat(computed.paddingTop) || 56.7;
      const paddingBottom = parseFloat(computed.paddingBottom) || 18.9;
      this.maxContentHeightPx = Math.max(550, heightPx - paddingTop - paddingBottom);
      probe.remove();
    } catch {
      this.maxContentHeightPx = 1047;
    }
  }

  private setupListeners(): void {
    // İçerik değiştikçe sayfaları yeniden düzenle
    this.editable.addEventListener('input', () => {
      this.scheduleRepaginate();
    });

    // Sayfalar arası Backspace (silme) geçişi
    this.editable.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Backspace') {
        this.handleBackspace(e);
      }
    });

    // İmleç hareket ettikçe mevcut sayfa numarasını bildir
    this.editable.addEventListener('keyup', () => {
      this.notifyCurrentPage();
    });

    this.editable.addEventListener('mouseup', () => {
      this.notifyCurrentPage();
    });
  }

  scheduleRepaginate(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.repaginate();
    }, 40);
  }

  /**
   * Sayfa yapısını garanti eder. Tüm içeriklerin .rye-page içinde olmasını sağlar.
   */
  ensurePageStructure(): void {
    let pages = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));

    if (pages.length === 0) {
      // Hiç sayfa yoksa tüm içeriği 1. sayfaya topla
      const page1 = this.createNewPage(1);

      while (this.editable.firstChild) {
        page1.appendChild(this.editable.firstChild);
      }

      if (page1.children.length === 0) {
        page1.innerHTML = '<p><br></p>';
      }

      this.editable.appendChild(page1);
      return;
    }

    // Sayfa dışında (doğrudan rye-editable içinde) kalmış sahipsiz düğümleri son sayfaya taşı
    const directChildren = Array.from(this.editable.childNodes);
    const lastPage = pages[pages.length - 1];

    directChildren.forEach(node => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (!el.classList.contains('rye-page')) {
          this.insertEditableBeforeTail(lastPage, el, false);
        }
      } else if (node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim()) {
        const p = document.createElement('p');
        p.textContent = node.nodeValue;
        this.insertEditableBeforeTail(lastPage, p, false);
        node.remove();
      }
    });

    // İlk sayfada hiç düzenlenebilir düğüm kalmadıysa güvenli bir boş paragraf tut
    if (this.getEditableChildren(pages[0]).length === 0) {
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      this.insertEditableBeforeTail(pages[0], p, false);
    }
  }

  private isFlowMeasuredNode(c: Element): boolean {
    return (
      !c.classList.contains('rye-page-footer-badge') &&
      !c.classList.contains('rye-page-break') &&
      !c.classList.contains('rye-tpl-page-header') &&
      !c.classList.contains('rye-tpl-page-footer')
    );
  }

  private getEditableChildren(pageEl: HTMLElement): HTMLElement[] {
    return Array.from(pageEl.children).filter(c => !this.isLockedNode(c)) as HTMLElement[];
  }

  private insertEditableBeforeTail(pageEl: HTMLElement, node: HTMLElement, atStart: boolean = false): void {
    const tailAnchor =
      pageEl.querySelector(':scope > .rye-tpl-bottom-block') ||
      pageEl.querySelector(':scope > .rye-tpl-page-footer') ||
      pageEl.querySelector(':scope > .rye-page-footer-badge');

    if (atStart) {
      const firstEditable = this.getEditableChildren(pageEl)[0];
      if (firstEditable) {
        pageEl.insertBefore(node, firstEditable);
        return;
      }
    }

    if (tailAnchor) {
      pageEl.insertBefore(node, tailAnchor);
    } else {
      pageEl.appendChild(node);
    }
  }

  private splitBottomSections(bottomHtml: string): { label: string; html: string; editableSlot?: 'ekIcerik' }[] {
    if (!bottomHtml || !bottomHtml.trim() || typeof document === 'undefined') {
      return [];
    }
    const temp = document.createElement('div');
    temp.innerHTML = bottomHtml;
    const rawChildren = Array.from(temp.children).filter((el) => {
      const txt = (el.textContent || '').replace(/[\u00A0\s]/g, '');
      const hasMedia = Boolean(el.querySelector('img, table, hr, svg'));
      const isEkSlot = el.getAttribute('data-rye-ek-icerik-slot') === 'true' || Boolean(el.querySelector('[data-rye-ek-icerik-slot="true"]'));
      return txt.length > 0 || hasMedia || isEkSlot;
    }) as HTMLElement[];

    const sections: { label: string; html: string; editableSlot?: 'ekIcerik' }[] = [];
    for (let idx = 0; idx < rawChildren.length; idx++) {
      const el = rawChildren[idx];
      const txt = (el.textContent || '').replace(/\u00A0/g, ' ').trim();

      if (el.getAttribute('data-rye-ek-icerik-slot') === 'true' || el.querySelector('[data-rye-ek-icerik-slot="true"]')) {
        sections.push({
          label: 'Ek İçerik (Düzenlenebilir)',
          html: el.innerHTML,
          editableSlot: 'ekIcerik'
        });
        continue;
      }

      // "Dağıtım :" başlığı ile hemen altındaki Gereği/Bilgi listesini birlikte tut
      if (/^Dağıtım\s*:$/i.test(txt) && idx + 1 < rawChildren.length) {
        const nextEl = rawChildren[idx + 1];
        sections.push({
          label: 'Dağıtım (Kilitli)',
          html: el.outerHTML + nextEl.outerHTML
        });
        idx++;
        continue;
      }

      let label = 'Şablon Alt Alanı (Kilitli)';
      if (/\b(OLUR|GİDEN)\b/.test(txt) || /Uygun görüşle/i.test(txt)) {
        label = 'Olur / Onay Makamı (Kilitli)';
      } else if (/^Ek\s*:/i.test(txt)) {
        label = 'Ekler (Kilitli)';
      } else if (/^Dağıtım/i.test(txt)) {
        label = 'Dağıtım (Kilitli)';
      } else if (idx === 0) {
        label = 'İmza Alanı (Kilitli)';
      }

      sections.push({ label, html: el.outerHTML });
    }

    return sections;
  }

  private createLockedEl(className: string, title: string, html: string): HTMLElement {
    const el = document.createElement('div');
    el.className = className;
    el.setAttribute('data-rye-locked', 'true');
    el.setAttribute('data-rye-label', title);
    el.setAttribute('contenteditable', 'false');
    el.innerHTML = html;
    return el;
  }

  /**
   * Sayfanın kullanılabilir içerik yüksekliğini hesaplar
   */
  private getPageContentHeight(pageEl: HTMLElement): number {
    const children = Array.from(pageEl.children).filter(c => this.isFlowMeasuredNode(c)) as HTMLElement[];

    if (children.length === 0) return 0;

    let total = 0;
    children.forEach(c => {
      let margin = 0;
      try {
        const computed = window.getComputedStyle(c);
        const mb = parseFloat(computed.marginBottom) || 0;
        const mt = parseFloat(computed.marginTop) || 0;
        margin = Math.max(mb, mt);
      } catch {}
      total += (c.offsetHeight || 0) + margin;
    });

    return total;
  }

  private getPrintableBottom(pageEl: HTMLElement): number | null {
    if (typeof pageEl.getBoundingClientRect !== 'function') return null;
    try {
      const pageRect = pageEl.getBoundingClientRect();
      if (pageRect.height <= 0) return null;
      const comp = window.getComputedStyle(pageEl);
      const paddingBottom = parseFloat(comp.paddingBottom) || 94.5;
      return pageRect.bottom - paddingBottom;
    } catch {
      return null;
    }
  }

  private collectSplitSegments(root: HTMLElement): {
    segments: Array<{ node: Node; start: number; end: number; isBr: boolean }>;
    totalLen: number;
  } {
    const segments: Array<{ node: Node; start: number; end: number; isBr: boolean }> = [];
    let totalLen = 0;
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT
    );
    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const len = node.nodeValue?.length || 0;
        if (len > 0) {
          segments.push({ node, start: totalLen, end: totalLen + len, isBr: false });
          totalLen += len;
        }
      } else if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === 'BR') {
        segments.push({ node, start: totalLen, end: totalLen + 1, isBr: true });
        totalLen += 1;
      }
      node = walker.nextNode();
    }
    return { segments, totalLen };
  }

  private resolveGlobalPos(
    segments: Array<{ node: Node; start: number; end: number; isBr: boolean }>,
    globalPos: number
  ): { node: Node; offset: number } | null {
    if (segments.length === 0) return null;
    const clamped = Math.max(0, Math.min(globalPos, segments[segments.length - 1].end));
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (clamped <= seg.end) {
        if (seg.isBr) {
          const parent = seg.node.parentNode;
          if (!parent) return null;
          const idx = Array.prototype.indexOf.call(parent.childNodes, seg.node);
          return { node: parent, offset: clamped <= seg.start ? idx : idx + 1 };
        }
        return { node: seg.node, offset: clamped - seg.start };
      }
    }
    const last = segments[segments.length - 1];
    if (last.isBr && last.node.parentNode) {
      const idx = Array.prototype.indexOf.call(last.node.parentNode.childNodes, last.node);
      return { node: last.node.parentNode, offset: idx + 1 };
    }
    return { node: last.node, offset: last.end - last.start };
  }

  private getCharAtGlobalPos(
    segments: Array<{ node: Node; start: number; end: number; isBr: boolean }>,
    globalPos: number
  ): string {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (globalPos >= seg.start && globalPos < seg.end) {
        if (seg.isBr) return '\n';
        return (seg.node.nodeValue || '')[globalPos - seg.start] || '';
      }
    }
    return '';
  }

  private computeCaretGlobalPos(
    root: HTMLElement,
    segments: Array<{ node: Node; start: number; end: number; isBr: boolean }>,
    container: Node,
    offset: number
  ): number | null {
    if (!root.contains(container)) return null;
    if (container.nodeType === Node.TEXT_NODE) {
      for (const seg of segments) {
        if (seg.node === container) {
          return seg.start + Math.min(offset, seg.end - seg.start);
        }
      }
    }
    try {
      const r = document.createRange();
      r.setStart(root, 0);
      r.setEnd(container, offset);
      return r.toString().length;
    } catch {
      return null;
    }
  }

  private isSplittableTextBlock(el: HTMLElement): boolean {
    return ['P', 'DIV', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'].includes(el.tagName);
  }

  private splitOverflowingBlock(
    pageEl: HTMLElement,
    block: HTMLElement,
    nextPage: HTMLElement,
    savedRangeData: {
      startContainer: Node;
      startOffset: number;
      endContainer: Node;
      endOffset: number;
      collapsed: boolean;
    } | null
  ): boolean {
    const printableBottom = this.getPrintableBottom(pageEl);
    if (printableBottom === null) return false;

    const { segments, totalLen } = this.collectSplitSegments(block);
    if (totalLen < 2) return false;

    const caretGlobalPos =
      savedRangeData && savedRangeData.collapsed && block.contains(savedRangeData.startContainer)
        ? this.computeCaretGlobalPos(block, segments, savedRangeData.startContainer, savedRangeData.startOffset)
        : null;

    const probeRange = document.createRange();
    let lo = 1;
    let hi = totalLen - 1;
    let bestFit = 0;

    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const pos = this.resolveGlobalPos(segments, mid);
      if (!pos) break;
      try {
        probeRange.setStart(block, 0);
        probeRange.setEnd(pos.node, pos.offset);
        const rects = probeRange.getClientRects();
        let bottom = probeRange.getBoundingClientRect().bottom;
        if (rects && rects.length > 0) {
          const lastRectBottom = rects[rects.length - 1].bottom;
          if (lastRectBottom > bottom) bottom = lastRectBottom;
        }
        if (bottom <= printableBottom + 0.5) {
          bestFit = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      } catch {
        break;
      }
    }

    if (bestFit <= 0 || bestFit >= totalLen) return false;

    // Kelime ortasından bölmemek için satır içinde geriye doğru en yakın boşluğu ara
    let splitPos = bestFit;
    let splitOnPlainSpace = false;
    const lookbackLimit = Math.max(1, bestFit - 60);
    for (let p = bestFit; p >= lookbackLimit; p--) {
      const ch = this.getCharAtGlobalPos(segments, p - 1);
      if (ch === ' ' || ch === '\t' || ch === '\n') {
        splitPos = p;
        splitOnPlainSpace = ch === ' ';
        break;
      }
    }

    if (splitPos <= 0 || splitPos >= totalLen) {
      splitPos = bestFit;
      splitOnPlainSpace = false;
    }

    const splitPoint = this.resolveGlobalPos(segments, splitPos);
    if (!splitPoint) return false;

    const tailRange = document.createRange();
    try {
      tailRange.setStart(splitPoint.node, splitPoint.offset);
      tailRange.setEnd(block, block.childNodes.length);
    } catch {
      return false;
    }

    const tailFragment = tailRange.extractContents();
    if (!tailFragment.textContent && !tailFragment.querySelector('img, br, table')) {
      return false;
    }

    // Bir sonraki sayfanın ilk bloğu zaten bu paragrafın devamıysa yeni blok açmadan başına ekle
    const nextEditableChildren = this.getEditableChildren(nextPage);
    const existingCont =
      nextEditableChildren.length > 0 && nextEditableChildren[0].getAttribute('data-rye-split-cont') === 'true'
        ? nextEditableChildren[0]
        : null;

    let targetCont: HTMLElement;
    if (existingCont) {
      if (existingCont.firstChild) {
        existingCont.insertBefore(tailFragment, existingCont.firstChild);
      } else {
        existingCont.appendChild(tailFragment);
      }
      targetCont = existingCont;
    } else {
      const contBlock = block.cloneNode(false) as HTMLElement;
      contBlock.removeAttribute('id');
      contBlock.style.textIndent = '0';
      contBlock.setAttribute('data-rye-split-cont', 'true');
      if (splitOnPlainSpace) {
        contBlock.setAttribute('data-rye-split-space', '1');
      }
      contBlock.appendChild(tailFragment);
      this.insertEditableBeforeTail(nextPage, contBlock, true);
      targetCont = contBlock;
    }

    // İmleç taşınan kısımdaydıysa yeni sayfadaki devam bloğuna kesintisiz taşı
    if (savedRangeData && caretGlobalPos !== null && caretGlobalPos >= splitPos) {
      const targetOffset = caretGlobalPos - splitPos;
      const contInfo = this.collectSplitSegments(targetCont);
      const mapped = this.resolveGlobalPos(contInfo.segments, targetOffset);
      if (mapped) {
        savedRangeData.startContainer = mapped.node;
        savedRangeData.startOffset = mapped.offset;
        savedRangeData.endContainer = mapped.node;
        savedRangeData.endOffset = mapped.offset;
      }
    }

    return true;
  }

  private splitOverflowingTable(pageEl: HTMLElement, table: HTMLTableElement, nextPage: HTMLElement): boolean {
    const printableBottom = this.getPrintableBottom(pageEl);
    if (printableBottom === null) return false;

    const tbody = table.querySelector('tbody') || table;
    const rows = Array.from(tbody.children).filter(el => el.tagName === 'TR') as HTMLTableRowElement[];
    if (rows.length <= 1) return false;

    let firstOverflowIdx = -1;
    for (let r = 1; r < rows.length; r++) {
      if (rows[r].getBoundingClientRect().bottom > printableBottom + 1) {
        firstOverflowIdx = r;
        break;
      }
    }
    if (firstOverflowIdx === -1) return false;

    const overflowRows = rows.slice(firstOverflowIdx);
    const nextEditableChildren = this.getEditableChildren(nextPage);
    const existingSplitTable =
      nextEditableChildren.length > 0 &&
      nextEditableChildren[0].tagName === 'TABLE' &&
      nextEditableChildren[0].getAttribute('data-rye-split-table') === 'true'
        ? (nextEditableChildren[0] as HTMLTableElement)
        : null;

    if (existingSplitTable) {
      const targetBody = existingSplitTable.querySelector('tbody') || existingSplitTable;
      const anchorRow = targetBody.firstChild;
      overflowRows.forEach((tr) => {
        if (anchorRow) targetBody.insertBefore(tr, anchorRow);
        else targetBody.appendChild(tr);
      });
    } else {
      const contTable = table.cloneNode(false) as HTMLTableElement;
      contTable.removeAttribute('id');
      contTable.setAttribute('data-rye-split-table', 'true');
      const thead = table.querySelector('thead');
      if (thead) {
        contTable.appendChild(thead.cloneNode(true));
      }
      const contTbody = document.createElement('tbody');
      overflowRows.forEach((tr) => contTbody.appendChild(tr));
      contTable.appendChild(contTbody);
      this.insertEditableBeforeTail(nextPage, contTable, true);
    }

    return true;
  }

  private isPageOverflowing(pageEl: HTMLElement): boolean {
    const children = Array.from(pageEl.children).filter(c => this.isFlowMeasuredNode(c)) as HTMLElement[];

    if (children.length === 0) return false;

    // 1. Tarayıcıda gerçek geometri (BoundingClientRect) ile alt kenar boşluğu kontrolü
    if (typeof pageEl.getBoundingClientRect === 'function') {
      try {
        const pageRect = pageEl.getBoundingClientRect();
        if (pageRect.height > 0) {
          const comp = window.getComputedStyle(pageEl);
          const paddingBottom = parseFloat(comp.paddingBottom) || 94.5;
          const printableBottom = pageRect.bottom - paddingBottom;

          let maxBottom = 0;
          for (let k = 0; k < children.length; k++) {
            const b = children[k].getBoundingClientRect().bottom;
            if (b > maxBottom) maxBottom = b;
          }

          if (maxBottom > pageRect.top) {
            return maxBottom > printableBottom + 1;
          }
        }
      } catch {}
    }

    // 2. scrollHeight kontrolü
    if (pageEl.scrollHeight > pageEl.clientHeight + 4) {
      return true;
    }

    // 3. İçerik toplam yüksekliği (JSDOM / headless test ortamı ve yedek kontrol)
    const contentH = this.getPageContentHeight(pageEl);
    if (contentH > 0 && contentH > this.maxContentHeightPx) {
      return true;
    }

    return false;
  }

  /**
   * Tüm sayfaları otomatik olarak düzenler, taşanları 2., 3. A4 sayfalarına aktarır
   */
  repaginate(): number {
    if (this.isRepaginating) return this.getPageCount();
    this.isRepaginating = true;

    try {
      this.ensurePageStructure();

      // İmleç veya seçim aralığını korumak için referans al (Seçim kaybını önler)
      const sel = window.getSelection();
      let savedRangeData: {
        startContainer: Node;
        startOffset: number;
        endContainer: Node;
        endOffset: number;
        collapsed: boolean;
      } | null = null;

      if (sel && sel.rangeCount > 0 && this.editable.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        const r = sel.getRangeAt(0);
        savedRangeData = {
          startContainer: r.startContainer,
          startOffset: r.startOffset,
          endContainer: r.endContainer,
          endOffset: r.endOffset,
          collapsed: r.collapsed
        };
      }

      let pages = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));
      const isTplActive = Boolean(this.templateSpec && this.templateSpec.enabled);

      // Düzenlenebilir Ek İçerik alanını reflow öncesi koru (imleç ve yapılan değişiklikler kaybolmasın)
      const existingEkEditable = this.editable.querySelector<HTMLElement>('[data-rye-ek-icerik-editable="true"]');
      const isEditingEkIcerik = Boolean(existingEkEditable && sel && sel.rangeCount > 0 && existingEkEditable.contains(sel.anchorNode));
      const isEkDirty = existingEkEditable?.getAttribute('data-rye-ek-dirty') === '1';
      if (existingEkEditable && (isEditingEkIcerik || isEkDirty)) {
        existingEkEditable.remove();
      }

      // Kilitli şablon alt bloğunu reflow öncesi geçici olarak ayır
      this.editable.querySelectorAll('.rye-tpl-bottom-block').forEach(el => el.remove());

      if (isTplActive && this.templateSpec && pages[0]) {
        const page1 = pages[0];
        let topBlock = page1.querySelector<HTMLElement>(':scope > .rye-tpl-top-block');
        if (this.templateSpec.topHtml.trim()) {
          if (!topBlock) {
            topBlock = this.createLockedEl('rye-tpl-top-block', 'Şablon Üst Alanı (Kilitli)', this.templateSpec.topHtml);
            page1.insertBefore(topBlock, page1.firstChild);
          } else {
            if (topBlock.innerHTML !== this.templateSpec.topHtml) {
              topBlock.innerHTML = this.templateSpec.topHtml;
            }
            if (page1.firstChild !== topBlock) {
              page1.insertBefore(topBlock, page1.firstChild);
            }
          }
          topBlock.querySelectorAll('img').forEach((img) => {
            if (!img.complete && !img.getAttribute('data-rye-img-hook')) {
              img.setAttribute('data-rye-img-hook', '1');
              img.addEventListener('load', () => this.scheduleRepaginate(), { once: true });
            }
          });
        } else if (topBlock) {
          topBlock.remove();
        }
        // Sonraki sayfalarda yanlışlıkla top-block kaldıysa temizle
        for (let k = 1; k < pages.length; k++) {
          pages[k].querySelectorAll(':scope > .rye-tpl-top-block').forEach(el => el.remove());
        }
      } else {
        this.editable.querySelectorAll('[data-rye-locked="true"]').forEach(el => el.remove());
        this.bottomOverflowedToNewPage = false;
      }

      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];

        // 1. Manuel Sayfa Sonu (.rye-page-break) Kontrolü
        const breakEl = page.querySelector<HTMLElement>('.rye-page-break');
        if (breakEl) {
          page.setAttribute('data-manual-break', 'true');
          let nextPage = pages[i + 1];
          if (!nextPage) {
            nextPage = this.createNewPage(i + 2);
            this.editable.appendChild(nextPage);
            pages.push(nextPage);
          }

          // breakEl eğer bir bloğun içindeyse (örneğin p içinde), o bloğu ve sonraki blokları aktar
          let topBlock: HTMLElement = breakEl;
          while (topBlock.parentElement && topBlock.parentElement !== page && topBlock.parentElement !== this.editable) {
            topBlock = topBlock.parentElement as HTMLElement;
          }

          // breakEl'den sonra gelen kardeş elemanları sonraki sayfaya aktar
          let nextSibling: Node | null = topBlock === breakEl ? breakEl.nextElementSibling : topBlock.nextElementSibling;
          const toMove: HTMLElement[] = [];
          while (nextSibling) {
            if (nextSibling.nodeType === Node.ELEMENT_NODE && !this.isLockedNode(nextSibling as Element)) {
              toMove.push(nextSibling as HTMLElement);
            }
            nextSibling = nextSibling.nextSibling;
          }

          toMove.forEach(el => {
            this.insertEditableBeforeTail(nextPage, el, false);
          });

          // breakEl'i DOM'dan kaldır
          breakEl.remove();
        }

        // 2. Yükseklik Aşımı (Overflow) -> Sonraki sayfaya aktarma (uzun paragraf ve tabloları satırından böl)
        let safetyCounter = 0;
        let movedDueToOverflow = false;
        while (this.isPageOverflowing(page) && safetyCounter < 100) {
          safetyCounter++;
          const contentChildren = this.getEditableChildren(page);
          if (contentChildren.length === 0) break;

          let nextPage = pages[i + 1];
          if (!nextPage) {
            nextPage = this.createNewPage(i + 2);
            this.editable.appendChild(nextPage);
            pages.push(nextPage);
          }

          const lastChild = contentChildren[contentChildren.length - 1];
          const printableBottom = this.getPrintableBottom(page);
          const lastRect = typeof lastChild.getBoundingClientRect === 'function' ? lastChild.getBoundingClientRect() : null;

          let didSplit = false;
          if (
            lastChild.tagName === 'TABLE' &&
            (contentChildren.length === 1 || (printableBottom !== null && lastRect !== null && lastRect.top < printableBottom - 40))
          ) {
            didSplit = this.splitOverflowingTable(page, lastChild as HTMLTableElement, nextPage);
          } else if (
            this.isSplittableTextBlock(lastChild) &&
            (contentChildren.length === 1 || (printableBottom !== null && lastRect !== null && lastRect.height > 55 && lastRect.top < printableBottom - 30))
          ) {
            didSplit = this.splitOverflowingBlock(page, lastChild, nextPage, savedRangeData);
          }

          if (didSplit) {
            movedDueToOverflow = true;
            continue;
          }

          if (contentChildren.length <= 1) break;

          this.insertEditableBeforeTail(nextPage, lastChild, true);
          movedDueToOverflow = true;
        }

        // 3. İçerik Geri Çekme (Underflow) -> Önceki sayfaya sığarsa geri alma
        // ÖNEMLİ: Taşma nedeniyle eleman sonraya aktarıldıysa veya sayfada manuel sayfa sonu varsa geri çekme yapılmaz!
        const nextPage = pages[i + 1];
        if (!movedDueToOverflow && nextPage) {
          const nextContentChildren = this.getEditableChildren(nextPage);

          if (nextContentChildren.length > 0) {
            const firstNext = nextContentChildren[0];
            const hasManualBreak = page.getAttribute('data-manual-break') === 'true';
            const isUserEditingFirstNext = sel && sel.anchorNode && firstNext.contains(sel.anchorNode);

            if (!hasManualBreak && !isUserEditingFirstNext) {
              const curEditableChildren = this.getEditableChildren(page);
              const lastCur = curEditableChildren[curEditableChildren.length - 1];
              const printableBottom = this.getPrintableBottom(page);

              // Bölünmüş paragraf devamıysa ve üst sayfada en az 1 satırlık yer açıldıysa geri birleştirip yeniden böl
              if (
                firstNext.getAttribute('data-rye-split-cont') === 'true' &&
                lastCur &&
                this.isSplittableTextBlock(lastCur) &&
                printableBottom !== null &&
                printableBottom - lastCur.getBoundingClientRect().bottom > 24
              ) {
                while (firstNext.firstChild) {
                  lastCur.appendChild(firstNext.firstChild);
                }
                firstNext.remove();
                if (this.isPageOverflowing(page)) {
                  this.splitOverflowingBlock(page, lastCur, nextPage, savedRangeData);
                }
              } else {
                const prevHeight = this.getPageContentHeight(page);
                let candidateHeight = 30;
                try {
                  const computed = window.getComputedStyle(firstNext);
                  const margin = (parseFloat(computed.marginTop) || 0) + (parseFloat(computed.marginBottom) || 0);
                  candidateHeight = (firstNext.offsetHeight || 30) + margin;
                } catch {}

                if (prevHeight + candidateHeight <= this.maxContentHeightPx - 50) {
                  this.insertEditableBeforeTail(page, firstNext, false);
                  // Eğer ekledikten sonra taşma oluştuysa geri koy
                  if (this.isPageOverflowing(page)) {
                    this.insertEditableBeforeTail(nextPage, firstNext, true);
                  }
                }
              }
            }
          }
        }

        // 4. Boş Sayfaları Temizleme (İlk sayfa asla silinmez)
        if (i > 0) {
          const contentChildren = this.getEditableChildren(page);
          const isUserOnThisPage = sel && sel.anchorNode && page.contains(sel.anchorNode);
          if (contentChildren.length === 0 && !isUserOnThisPage) {
            page.remove();
            pages.splice(i, 1);
            i--;
          }
        }
      }

      // 5. Kilitli Şablon Alt Bloğu (İmza / Ekler / Dağıtım / Olur) Bölüm Bazlı Akış & Taşma Kontrolü
      pages = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));
      this.bottomOverflowedToNewPage = false;

      if (isTplActive && this.templateSpec && this.templateSpec.bottomHtml.trim() && pages.length > 0) {
        const bottomSections = this.splitBottomSections(this.templateSpec.bottomHtml);
        let targetPage = pages[pages.length - 1];

        for (const section of bottomSections) {
          let sectionBlock: HTMLElement;
          if (section.editableSlot === 'ekIcerik') {
            sectionBlock = document.createElement('div');
            sectionBlock.className = 'rye-tpl-bottom-block rye-tpl-ek-icerik-block';
            sectionBlock.setAttribute('data-rye-locked', 'true');
            sectionBlock.setAttribute('data-rye-label', section.label);
            sectionBlock.setAttribute('contenteditable', 'false');

            let innerEditable: HTMLElement;
            if (existingEkEditable && (isEditingEkIcerik || isEkDirty)) {
              innerEditable = existingEkEditable;
            } else {
              innerEditable = document.createElement('div');
              innerEditable.className = 'rye-tpl-ek-icerik-editable';
              innerEditable.setAttribute('data-rye-ek-icerik-editable', 'true');
              innerEditable.setAttribute('contenteditable', 'true');
              innerEditable.innerHTML = section.html;
            }
            sectionBlock.appendChild(innerEditable);
          } else {
            sectionBlock = this.createLockedEl(
              'rye-tpl-bottom-block',
              section.label,
              section.html
            );
          }
          const tailFooter =
            targetPage.querySelector(':scope > .rye-tpl-page-footer') ||
            targetPage.querySelector(':scope > .rye-page-footer-badge');
          if (tailFooter) {
            targetPage.insertBefore(sectionBlock, tailFooter);
          } else {
            targetPage.appendChild(sectionBlock);
          }

          const flowChildrenCount = Array.from(targetPage.children).filter(
            c => this.isFlowMeasuredNode(c)
          ).length;

          if (flowChildrenCount > 1 && this.isPageOverflowing(targetPage)) {
            const overflowPage = this.createNewPage(pages.length + 1);
            this.editable.appendChild(overflowPage);
            overflowPage.appendChild(sectionBlock);
            pages.push(overflowPage);
            targetPage = overflowPage;
            this.bottomOverflowedToNewPage = true;
          }
        }
      }

      // 6. Sayfa Üstbilgisi, Altbilgisi ve Sayfa Numarası Rozetlerini Güncelle
      pages = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));
      const totalPages = pages.length;

      pages.forEach((p, idx) => {
        const pageNum = idx + 1;
        p.setAttribute('data-page', String(pageNum));

        if (isTplActive && this.templateSpec) {
          const opts = this.templateSpec.options;

          // Üstbilgi (Gizlilik)
          const showHeader = Boolean(this.templateSpec.headerHtml.trim()) && (pageNum > 1 || opts.displayHeaderOnFirstPage);
          let hdrEl = p.querySelector<HTMLElement>(':scope > .rye-tpl-page-header');
          if (showHeader) {
            if (!hdrEl) {
              hdrEl = this.createLockedEl('rye-tpl-page-header', 'Üstbilgi (Kilitli)', this.templateSpec.headerHtml);
              p.insertBefore(hdrEl, p.firstChild);
            } else if (hdrEl.innerHTML !== this.templateSpec.headerHtml) {
              hdrEl.innerHTML = this.templateSpec.headerHtml;
            }
          } else if (hdrEl) {
            hdrEl.remove();
          }

          // Sabit Altbilgi (e-İmza + Adres + Bilgi İçin + Sayfa X/Y)
          const showFooter = Boolean(this.templateSpec.footerHtml.trim()) && (!opts.footerOnlyOnLastPage || pageNum === totalPages);
          let ftrEl = p.querySelector<HTMLElement>(':scope > .rye-tpl-page-footer');
          if (showFooter) {
            const pageNumHtml = (opts.pageNumberTemplate || '')
              .replace(/\{Page\}/g, String(pageNum))
              .replace(/\{PageCount\}/g, String(totalPages));
            const fullFooterHtml = `${this.templateSpec.footerHtml}${pageNumHtml}`;
            if (!ftrEl) {
              ftrEl = this.createLockedEl('rye-tpl-page-footer', 'Altbilgi (Kilitli)', fullFooterHtml);
              p.appendChild(ftrEl);
            } else if (ftrEl.innerHTML !== fullFooterHtml) {
              ftrEl.innerHTML = fullFooterHtml;
            }
          } else if (ftrEl) {
            ftrEl.remove();
          }
        }

        let badge = p.querySelector<HTMLElement>('.rye-page-footer-badge');
        if (!badge) {
          badge = document.createElement('div');
          badge.className = 'rye-page-footer-badge';
          badge.setAttribute('contenteditable', 'false');
          p.appendChild(badge);
        }
        if (isTplActive && this.templateSpec && this.templateSpec.footerHtml.trim()) {
          badge.textContent = '';
          badge.style.display = 'none';
        } else {
          badge.style.display = '';
          // Yönetmelik 27. Madde: Çok sayfalı belgelerde sayfanın ortasında '1/11' şeklinde belirtilir
          badge.textContent = totalPages > 1 ? `${pageNum}/${totalPages}` : '';
        }
      });

      // Seçimi veya imleci tekrar odakla (Seçim kaybını önler)
      if (savedRangeData && savedRangeData.startContainer.isConnected && savedRangeData.endContainer.isConnected && sel) {
        try {
          const range = document.createRange();
          const maxStart = savedRangeData.startContainer.nodeType === Node.TEXT_NODE
            ? (savedRangeData.startContainer.textContent?.length || 0)
            : savedRangeData.startContainer.childNodes.length;
          const maxEnd = savedRangeData.endContainer.nodeType === Node.TEXT_NODE
            ? (savedRangeData.endContainer.textContent?.length || 0)
            : savedRangeData.endContainer.childNodes.length;

          range.setStart(savedRangeData.startContainer, Math.min(savedRangeData.startOffset, maxStart));
          range.setEnd(savedRangeData.endContainer, Math.min(savedRangeData.endOffset, maxEnd));

          if (savedRangeData.collapsed) {
            range.collapse(true);
          }

          sel.removeAllRanges();
          sel.addRange(range);
        } catch {
          // Konum korunamadıysa sessizce geç
        }
      }

      this.notifyCurrentPage();
      return totalPages;
    } finally {
      this.isRepaginating = false;
    }
  }

  private createNewPage(pageNum: number): HTMLElement {
    const page = document.createElement('div');
    page.className = 'rye-page';
    page.setAttribute('data-page', String(pageNum));
    return page;
  }

  private handleBackspace(e: KeyboardEvent): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;

    const anchor = sel.anchorNode;
    if (!anchor) return;

    const currentBlock = anchor.nodeType === Node.ELEMENT_NODE
      ? (anchor as HTMLElement)
      : anchor.parentElement;

    if (!currentBlock) return;

    const currentPage = currentBlock.closest('.rye-page') as HTMLElement;
    if (!currentPage) return;

    const pageNum = parseInt(currentPage.getAttribute('data-page') || '1', 10);
    if (pageNum <= 1) return; // İlk sayfadaysa normal silme çalışır

    let topBlock: HTMLElement | null = currentBlock;
    while (topBlock && topBlock.parentElement !== currentPage && topBlock.parentElement !== this.editable) {
      topBlock = topBlock.parentElement;
    }

    if (!topBlock || topBlock.parentElement !== currentPage) return;

    // İkinci veya sonraki sayfanın ilk düzenlenebilir elemanının en başındaysa
    const firstContentBlock = this.getEditableChildren(currentPage)[0];

    if (topBlock === firstContentBlock && sel.anchorOffset === 0) {
      const prevPage = currentPage.previousElementSibling as HTMLElement;
      if (prevPage && prevPage.classList.contains('rye-page')) {
        e.preventDefault();

        // Manuel sayfa sonu işaretini kaldır (sayfaların sorunsuz birleşmesini sağlar)
        prevPage.removeAttribute('data-manual-break');

        // Önceki sayfanın son düzenlenebilir elemanını bul ve imleci oraya taşı
        const prevContentChildren = this.getEditableChildren(prevPage);
        const lastBlockPrev = prevContentChildren[prevContentChildren.length - 1] as HTMLElement;

        if (lastBlockPrev) {
          // İçeriği birleştir veya taşı
          if (topBlock.textContent?.trim() === '') {
            topBlock.remove();
          } else if (topBlock.getAttribute('data-rye-split-cont') === 'true') {
            while (topBlock.firstChild) {
              lastBlockPrev.appendChild(topBlock.firstChild);
            }
            topBlock.remove();
          } else {
            this.insertEditableBeforeTail(prevPage, topBlock, false);
          }

          // İmleci önceki bloğun sonuna koy
          const range = document.createRange();
          range.selectNodeContents(lastBlockPrev);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);

          this.repaginate();
        }
      }
    }
  }

  notifyCurrentPage(): void {
    if (!this.onChange) return;

    const sel = window.getSelection();
    let currentNum = 1;

    if (sel && sel.anchorNode) {
      const el = sel.anchorNode.nodeType === Node.ELEMENT_NODE
        ? (sel.anchorNode as HTMLElement)
        : sel.anchorNode.parentElement;
      const pageEl = el?.closest('.rye-page');
      if (pageEl) {
        currentNum = parseInt(pageEl.getAttribute('data-page') || '1', 10);
      }
    }

    const totalPages = this.getPageCount();
    this.onChange(currentNum, totalPages, {
      bottomOverflowed: this.bottomOverflowedToNewPage
    });
  }

  getPageCount(): number {
    return this.editable.querySelectorAll(':scope > .rye-page').length || 1;
  }

  /**
   * Tüm sayfalardaki saf kullanıcı HTML içeriğini alır (kilitli şablonları, sayfa rozetlerini temizler)
   */
  getData(): string {
    const pages = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));
    if (pages.length === 0) {
      return this.editable.innerHTML;
    }

    const result = document.createElement('div');
    let hasContent = false;

    pages.forEach((page, idx) => {
      const clone = page.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('[data-rye-locked="true"]').forEach(b => b.remove());
      clone.querySelectorAll('.rye-page-footer-badge').forEach(b => b.remove());
      clone.querySelectorAll('.rye-page-break').forEach(b => b.remove());

      const children = Array.from(clone.childNodes);
      const pageHasContent = clone.innerHTML.trim().length > 0;
      if (!pageHasContent) return;

      if (hasContent && idx > 0 && pages[idx - 1].getAttribute('data-manual-break') === 'true') {
        const br = document.createElement('div');
        br.className = 'rye-page-break';
        br.setAttribute('contenteditable', 'false');
        br.setAttribute('style', 'page-break-after: always; break-after: page;');
        result.appendChild(br);
      }

      children.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as HTMLElement;
          if (el.getAttribute('data-rye-split-cont') === 'true') {
            const prev = result.lastElementChild as HTMLElement | null;
            if (prev && !prev.classList.contains('rye-page-break') && this.isSplittableTextBlock(prev)) {
              while (el.firstChild) {
                prev.appendChild(el.firstChild);
              }
              return;
            }
            el.removeAttribute('data-rye-split-cont');
            el.removeAttribute('data-rye-split-space');
          } else if (el.getAttribute('data-rye-split-table') === 'true') {
            const prev = result.lastElementChild as HTMLElement | null;
            if (prev && prev.tagName === 'TABLE') {
              const prevBody = prev.querySelector('tbody') || prev;
              const srcBody = el.querySelector('tbody') || el;
              Array.from(srcBody.children)
                .filter(c => c.tagName === 'TR')
                .forEach(tr => prevBody.appendChild(tr));
              return;
            }
            el.removeAttribute('data-rye-split-table');
          }
        }
        result.appendChild(node);
      });

      hasContent = true;
    });

    return result.innerHTML.trim();
  }

  /**
   * İç içe geçmiş .rye-page-break elemanlarını en üst seviyeye çıkarır
   */
  private flattenPageBreaks(container: HTMLElement): void {
    const breaks = Array.from(container.querySelectorAll<HTMLElement>('.rye-page-break'));
    breaks.forEach(br => {
      let parent = br.parentElement;
      while (parent && parent !== container) {
        const nextSiblings: Node[] = [];
        let sib = br.nextSibling;
        while (sib) {
          nextSiblings.push(sib);
          sib = sib.nextSibling;
        }

        const clone = parent.cloneNode(false) as HTMLElement;
        nextSiblings.forEach(n => clone.appendChild(n));

        parent.after(br);
        if (clone.childNodes.length > 0) {
          br.after(clone);
        }
        parent = br.parentElement;
      }
    });
  }

  /**
   * Dışarıdan HTML yükler ve sayfaları baştan dağıtır.
   * İçe aktarılan belgelerdeki sayfa sonlarını (.rye-page-break) ayrı A4 sayfalarına bölerek kusursuz sayfa geçişleri oluşturur.
   */
  setData(html: string): void {
    this.editable.innerHTML = '';
    let cleanHtml = (html && html.trim()) ? html : '<p><br></p>';

    // Yanlışlıkla gönderilmiş kilitli şablon blokları varsa temizle
    if (cleanHtml.includes('data-rye-locked') && typeof document !== 'undefined') {
      const sanitizer = document.createElement('div');
      sanitizer.innerHTML = cleanHtml;
      sanitizer.querySelectorAll('[data-rye-locked="true"]').forEach(el => el.remove());
      cleanHtml = sanitizer.innerHTML.trim() || '<p><br></p>';
    }

    // 1. Eğer HTML zaten hazır .rye-page sayfaları içeriyorsa doğrudan yükle
    if (cleanHtml.includes('class="rye-page"')) {
      this.editable.innerHTML = cleanHtml;
      this.ensurePageStructure();
      this.repaginate();
      return;
    }

    // 2. Eğer HTML sayfa sonları (.rye-page-break) içeriyorsa, her bölümü ayrı A4 sayfasına yerleştir
    if (cleanHtml.includes('rye-page-break')) {
      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = cleanHtml;

      this.flattenPageBreaks(tempDiv);

      const pageSegments: Node[][] = [[]];
      let currentSegmentIdx = 0;

      Array.from(tempDiv.childNodes).forEach(node => {
        if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).classList.contains('rye-page-break')) {
          currentSegmentIdx++;
          pageSegments[currentSegmentIdx] = [];
        } else {
          pageSegments[currentSegmentIdx].push(node);
        }
      });

      pageSegments.forEach((segmentNodes, idx) => {
        const page = this.createNewPage(idx + 1);
        if (idx < pageSegments.length - 1) {
          page.setAttribute('data-manual-break', 'true');
        }
        if (segmentNodes.length === 0) {
          page.innerHTML = '<p><br></p>';
        } else {
          segmentNodes.forEach(n => page.appendChild(n));
        }
        this.editable.appendChild(page);
      });

      this.repaginate();
      return;
    }

    // 3. Tek parça HTML (sayfa sonu içermeyen standart metin)
    const page1 = this.createNewPage(1);
    page1.innerHTML = cleanHtml;
    this.editable.appendChild(page1);
    this.repaginate();
  }
}
