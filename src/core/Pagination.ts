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
        container.style.setProperty('--rye-tpl-para-spacing', o.bodyParaSpacing || '0px');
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
    // Sayfalar arası Backspace / Delete sınır geçişi
    this.editable.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Backspace') {
        this.handleBackspace(e);
      } else if (e.key === 'Delete') {
        this.handleDelete(e);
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
      this.debounceTimer = null;
      this.repaginate();
    }, 32);
  }

  /**
   * Hızlı yazım sırasında yalnızca sayfa taşması, alt sayfadan yukarı çekilecek boşluk
   * veya yapısal bozulma varsa tam repaginate çalıştırır; aksi halde DOM ve imlece dokunmaz.
   */
  public repaginateIfNeeded(): number {
    if (this.isRepaginating) return this.getPageCount();

    const pages = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));
    if (pages.length === 0) {
      return this.repaginate();
    }

    // Doğrudan editable altında sahipsiz düğüm veya iç içe geçmiş .rye-page veya yeni sayfa sonu varsa tam düzenle
    for (let c = 0; c < this.editable.childNodes.length; c++) {
      const n = this.editable.childNodes[c];
      if (n.nodeType === Node.ELEMENT_NODE && !(n as HTMLElement).classList.contains('rye-page')) {
        return this.repaginate();
      }
      if (n.nodeType === Node.TEXT_NODE && n.nodeValue && n.nodeValue.trim().length > 0) {
        return this.repaginate();
      }
    }

    if (
      this.editable.querySelector('.rye-page .rye-page') ||
      this.editable.querySelector('.rye-page-break')
    ) {
      return this.repaginate();
    }

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (this.isPageOverflowing(page)) {
        return this.repaginate();
      }

      const editableKids = this.getEditableChildren(page);
      const bottomKids = Array.from(page.querySelectorAll<HTMLElement>(':scope > .rye-tpl-bottom-block'));
      if (i > 0 && editableKids.length === 0 && bottomKids.length === 0) {
        return this.repaginate();
      }

      const nextPage = pages[i + 1];
      if (nextPage && page.getAttribute('data-manual-break') !== 'true') {
        const printableBottom = this.getPrintableBottom(page);
        const flowKids = Array.from(page.children).filter(el => this.isFlowMeasuredNode(el)) as HTMLElement[];
        if (printableBottom !== null && flowKids.length > 0) {
          let maxBottom = 0;
          for (let k = 0; k < flowKids.length; k++) {
            const b = flowKids[k].getBoundingClientRect().bottom;
            if (b > maxBottom) maxBottom = b;
          }
          const freeSpacePx = printableBottom - maxBottom;
          const nextEditable = this.getEditableChildren(nextPage);
          if (nextEditable.length > 0 && freeSpacePx >= 21) {
            return this.repaginate();
          }
          if (nextEditable.length === 0) {
            const nextBottoms = Array.from(nextPage.querySelectorAll<HTMLElement>(':scope > .rye-tpl-bottom-block'));
            if (nextBottoms.length > 0) {
              const firstBotH = nextBottoms[0].getBoundingClientRect().height || 40;
              if (freeSpacePx >= firstBotH + 4) {
                return this.repaginate();
              }
            }
          }
        } else if (editableKids.length === 0 && this.getEditableChildren(nextPage).length > 0) {
          return this.repaginate();
        }
      }
    }

    this.notifyCurrentPage();
    return pages.length;
  }

  /**
   * Sayfa yapısını garanti eder, yapıştırma/silme kaynaklı iç içe .rye-page veya
   * sahipsiz metin düğümlerini temizler.
   */
  ensurePageStructure(): void {
    // 0. İç içe geçmiş .rye-page varsa dış sayfaya aç ve içteki kilitli şablon kopyalarını sil
    const nestedPages = Array.from(this.editable.querySelectorAll<HTMLElement>('.rye-page .rye-page'));
    nestedPages.forEach((nested) => {
      const outerPage = nested.parentElement?.closest<HTMLElement>('.rye-page');
      nested.querySelectorAll('[data-rye-locked="true"], .rye-page-footer-badge').forEach(el => el.remove());
      if (outerPage && nested.parentElement) {
        let insertionRef: HTMLElement = nested;
        while (insertionRef.parentElement && insertionRef.parentElement !== outerPage) {
          insertionRef = insertionRef.parentElement;
        }
        Array.from(nested.childNodes).forEach((child) => {
          if (child.nodeType === Node.ELEMENT_NODE) {
            outerPage.insertBefore(child, insertionRef);
          } else if (child.nodeType === Node.TEXT_NODE && child.nodeValue?.trim()) {
            const p = document.createElement('p');
            p.textContent = child.nodeValue;
            outerPage.insertBefore(p, insertionRef);
          }
        });
      }
      nested.remove();
    });

    let pages = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));

    if (pages.length === 0) {
      const page1 = this.createNewPage(1);
      while (this.editable.firstChild) {
        page1.appendChild(this.editable.firstChild);
      }
      if (page1.children.length === 0) {
        page1.innerHTML = '<p><br></p>';
      }
      this.editable.appendChild(page1);
      pages = [page1];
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
      } else if (node.nodeType === Node.TEXT_NODE) {
        node.remove();
      }
    });

    // Düzenlenebilir blokların içine yanlışlıkla yapışmış kilitli şablon kalıntılarını temizle
    // ve doğrudan .rye-page altında kalan çıplak metin/satır içi düğümleri <p> içine sar
    const inlineTags = new Set(['SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP', 'FONT', 'A', 'BR']);
    const blockChildTags = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE']);
    pages.forEach((pg) => {
      this.getEditableChildren(pg).forEach((blk) => {
        blk.querySelectorAll('[data-rye-locked="true"], .rye-page-footer-badge, .rye-tpl-page-footer, .rye-tpl-page-header').forEach(el => el.remove());

        // Yapıştırılan içerik birden fazla paragrafı tek bir düz <div> içine sardıysa
        // sayfa bölünmesinin doğru çalışması için sarmalayıcıyı aç
        if (blk.tagName === 'DIV' && blk.parentElement === pg) {
          const st = blk.getAttribute('style') || '';
          const hasBoxStyle = /border|background|display\s*:\s*(?:flex|grid|table)|padding|page-break-inside\s*:\s*avoid|break-inside\s*:\s*avoid/i.test(st);
          if (!hasBoxStyle) {
            const directBlockKids = Array.from(blk.children).filter(c => blockChildTags.has(c.tagName));
            const hasDirectText = Array.from(blk.childNodes).some(
              n => n.nodeType === Node.TEXT_NODE && (n.nodeValue || '').trim().length > 0
            );
            if (directBlockKids.length > 0 && !hasDirectText) {
              while (blk.firstChild) {
                pg.insertBefore(blk.firstChild, blk);
              }
              blk.remove();
            }
          }
        }
      });

      const rawNodes = Array.from(pg.childNodes);
      let pendingRun: Node[] = [];
      const flushRun = (beforeNode: Node | null) => {
        if (pendingRun.length === 0) return;
        const hasMeaningful = pendingRun.some(n =>
          n.nodeType === Node.ELEMENT_NODE || (n.nodeType === Node.TEXT_NODE && (n.nodeValue || '').trim().length > 0)
        );
        if (hasMeaningful) {
          const wrapper = document.createElement('p');
          pendingRun.forEach(n => wrapper.appendChild(n));
          if (beforeNode && beforeNode.parentNode === pg) {
            pg.insertBefore(wrapper, beforeNode);
          } else {
            this.insertEditableBeforeTail(pg, wrapper, false);
          }
        } else {
          pendingRun.forEach(n => n.parentNode?.removeChild(n));
        }
        pendingRun = [];
      };

      for (const n of rawNodes) {
        if (n.nodeType === Node.TEXT_NODE) {
          pendingRun.push(n);
        } else if (n.nodeType === Node.ELEMENT_NODE) {
          const el = n as HTMLElement;
          if (!this.isLockedNode(el) && inlineTags.has(el.tagName)) {
            pendingRun.push(el);
          } else {
            flushRun(el);
          }
        }
      }
      flushRun(null);
    });

    // Tüm belgede hiç düzenlenebilir düğüm kalmadıysa ilk sayfada güvenli bir boş paragraf tut
    const totalEditableCount = pages.reduce((acc, pg) => acc + this.getEditableChildren(pg).length, 0);
    if (totalEditableCount === 0) {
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
    let rawChildren = Array.from(temp.children).filter((el) => {
      const txt = (el.textContent || '').replace(/[\u00A0\s]/g, '');
      const hasMedia = Boolean(el.querySelector('img, table, hr, svg'));
      const isEkSlot = el.getAttribute('data-rye-ek-icerik-slot') === 'true' || Boolean(el.querySelector('[data-rye-ek-icerik-slot="true"]'));
      return txt.length > 0 || hasMedia || isEkSlot;
    }) as HTMLElement[];

    // Özel sunucu şablonları İmza/Ek/Olur bloklarını tek bir sarmalayıcı <div> içine koyduysa bağımsız akış için aç
    if (
      rawChildren.length === 1 &&
      rawChildren[0].tagName === 'DIV' &&
      rawChildren[0].getAttribute('data-rye-ek-icerik-slot') !== 'true' &&
      !/display\s*:\s*flex/i.test(rawChildren[0].getAttribute('style') || '') &&
      !/page-break-inside\s*:\s*avoid/i.test(rawChildren[0].getAttribute('style') || '')
    ) {
      const innerKids = Array.from(rawChildren[0].children).filter((el) => {
        const txt = (el.textContent || '').replace(/[\u00A0\s]/g, '');
        const hasMedia = Boolean(el.querySelector('img, table, hr, svg'));
        const isEkSlot = el.getAttribute('data-rye-ek-icerik-slot') === 'true' || Boolean(el.querySelector('[data-rye-ek-icerik-slot="true"]'));
        return txt.length > 0 || hasMedia || isEkSlot;
      }) as HTMLElement[];
      if (innerKids.length > 1) {
        rawChildren = innerKids;
      }
    }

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

  private getPageScaleY(pageEl: HTMLElement, pageRectHeight?: number): number {
    const rectH = pageRectHeight ?? pageEl.getBoundingClientRect().height;
    const layoutH = pageEl.offsetHeight;
    if (rectH > 0 && layoutH > 0) {
      return rectH / layoutH;
    }
    return 1;
  }

  private getPrintableBottom(pageEl: HTMLElement): number | null {
    if (typeof pageEl.getBoundingClientRect !== 'function') return null;
    try {
      const pageRect = pageEl.getBoundingClientRect();
      if (pageRect.height <= 0) return null;
      const scaleY = this.getPageScaleY(pageEl, pageRect.height);
      const comp = window.getComputedStyle(pageEl);
      const paddingBottom = parseFloat(comp.paddingBottom) || 94.5;
      return pageRect.bottom - paddingBottom * scaleY;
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

  private splitSeqCounter: number = 0;

  private pruneEmptyInlines(root: HTMLElement): void {
    const empties = Array.from(root.querySelectorAll('span, b, strong, i, em, u, s, strike, font'));
    for (let i = empties.length - 1; i >= 0; i--) {
      const el = empties[i];
      if (!el.textContent && !el.querySelector('img, br, input, table')) {
        el.remove();
      }
    }
  }

  private getCharRectAtPos(
    segments: Array<{ node: Node; start: number; end: number; isBr: boolean }>,
    pos: number
  ): DOMRect | null {
    const startPt = this.resolveGlobalPos(segments, pos);
    const endPt = this.resolveGlobalPos(segments, pos + 1);
    if (!startPt || !endPt) return null;
    try {
      const r = document.createRange();
      r.setStart(startPt.node, startPt.offset);
      r.setEnd(endPt.node, endPt.offset);
      const rects = r.getClientRects();
      if (rects && rects.length > 0) {
        return rects[rects.length - 1];
      }
      const br = r.getBoundingClientRect();
      return br.height > 0 || br.width > 0 ? br : null;
    } catch {
      return null;
    }
  }

  private splitOverflowingBlock(
    pageEl: HTMLElement,
    block: HTMLElement,
    nextPage: HTMLElement
  ): boolean {
    const printableBottom = this.getPrintableBottom(pageEl);
    if (printableBottom === null) return false;
    const scaleY = this.getPageScaleY(pageEl);
    const clipTol = 0.35 * scaleY;
    let minLinePx = 15 * scaleY;
    try {
      const compLh = parseFloat(window.getComputedStyle(block).lineHeight);
      if (!isNaN(compLh) && compLh > 0) {
        minLinePx = Math.max(10, compLh * 0.85) * scaleY;
      }
    } catch {}

    const blockRect = block.getBoundingClientRect();
    if (blockRect.height > 0 && blockRect.top > printableBottom - minLinePx) {
      return false;
    }

    const { segments, totalLen } = this.collectSplitSegments(block);
    if (totalLen < 2) return false;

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
        if (bottom <= printableBottom + clipTol) {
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
    let foundWordBoundary = false;
    let splitOnPlainSpace = false;
    const lookbackLimit = Math.max(1, bestFit - 60);
    for (let p = bestFit; p >= lookbackLimit; p--) {
      const ch = this.getCharAtGlobalPos(segments, p - 1);
      if (ch === ' ' || ch === '\t' || ch === '\n') {
        splitPos = p;
        foundWordBoundary = true;
        splitOnPlainSpace = ch === ' ';
        break;
      }
    }

    // İlk kelimenin tamamı bile sığmadıysa ve sayfada başka blok varsa kelimeyi ortadan kesme, bloğu bütün taşı
    if (!foundWordBoundary && bestFit < 60 && this.getEditableChildren(pageEl).length > 1) {
      return false;
    }

    if (splitPos <= 0 || splitPos >= totalLen) {
      splitPos = bestFit;
      splitOnPlainSpace = false;
    }

    // Aynı görsel satırda 14pt+ daha büyük bir kelime nedeniyle satırın sağ yarısı taştıysa
    // satırı ortadan bölmek yerine bir üst görsel satırın sonundan böl
    let nextNonSpace = splitPos;
    while (nextNonSpace < totalLen - 1) {
      const c = this.getCharAtGlobalPos(segments, nextNonSpace);
      if (c !== ' ' && c !== '\t') break;
      nextNonSpace++;
    }
    const beforeRect = this.getCharRectAtPos(segments, Math.max(0, splitPos - 1));
    const afterRect = this.getCharRectAtPos(segments, nextNonSpace);
    if (
      beforeRect &&
      afterRect &&
      afterRect.bottom > printableBottom + clipTol &&
      Math.abs(afterRect.top - beforeRect.top) < 8 * scaleY
    ) {
      let prevLineEnd = splitPos - 1;
      while (prevLineEnd > 0) {
        const step = prevLineEnd > 8 ? 6 : 1;
        const testPos = Math.max(0, prevLineEnd - step);
        const tr = this.getCharRectAtPos(segments, testPos);
        if (tr && tr.top < afterRect.top - 6) {
          // Tam satır geçiş noktasını ileri doğru netleştir
          let exactEnd = testPos;
          for (let f = testPos + 1; f <= prevLineEnd; f++) {
            const fr = this.getCharRectAtPos(segments, f);
            if (fr && fr.top < afterRect.top - 6) {
              exactEnd = f;
            } else {
              break;
            }
          }
          prevLineEnd = exactEnd + 1;
          break;
        }
        if (testPos === 0) {
          prevLineEnd = 0;
          break;
        }
        prevLineEnd = testPos;
      }

      if (prevLineEnd <= 0) {
        if (this.getEditableChildren(pageEl).length > 1) {
          return false;
        }
      } else {
        let adjusted = prevLineEnd;
        const lb2 = Math.max(1, prevLineEnd - 40);
        for (let p = prevLineEnd; p >= lb2; p--) {
          const ch = this.getCharAtGlobalPos(segments, p - 1);
          if (ch === ' ' || ch === '\t' || ch === '\n') {
            adjusted = p;
            splitOnPlainSpace = ch === ' ';
            break;
          }
        }
        splitPos = adjusted;
      }
    }

    if (splitPos <= 0 || splitPos >= totalLen) return false;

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

    let splitId = block.getAttribute('data-rye-split-of') || block.getAttribute('data-rye-split-id');
    if (!splitId) {
      this.splitSeqCounter = (this.splitSeqCounter + 1) % 1_000_000;
      splitId = `s${this.splitSeqCounter}`;
      block.setAttribute('data-rye-split-id', splitId);
    }
    block.setAttribute('data-rye-split-src', 'true');

    const contBlock = block.cloneNode(false) as HTMLElement;
    contBlock.removeAttribute('id');
    contBlock.removeAttribute('data-rye-split-id');
    contBlock.removeAttribute('data-rye-split-src');
    contBlock.setAttribute('data-rye-split-cont', 'true');
    contBlock.setAttribute('data-rye-split-of', splitId);
    if (splitOnPlainSpace) {
      contBlock.setAttribute('data-rye-split-space', '1');
    } else {
      contBlock.removeAttribute('data-rye-split-space');
    }
    contBlock.appendChild(tailFragment);
    this.pruneEmptyInlines(block);
    this.pruneEmptyInlines(contBlock);
    this.insertEditableBeforeTail(nextPage, contBlock, true);

    return true;
  }

  private splitOverflowingTable(pageEl: HTMLElement, table: HTMLTableElement, nextPage: HTMLElement): boolean {
    const printableBottom = this.getPrintableBottom(pageEl);
    if (printableBottom === null) return false;
    const tblTol = 0.35 * this.getPageScaleY(pageEl);

    const tbody = table.querySelector('tbody') || table;
    const rows = Array.from(tbody.children).filter(el => el.tagName === 'TR') as HTMLTableRowElement[];
    if (rows.length <= 1) return false;

    let firstOverflowIdx = -1;
    for (let r = 1; r < rows.length; r++) {
      if (rows[r].getBoundingClientRect().bottom > printableBottom + tblTol) {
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
          const scaleY = this.getPageScaleY(pageEl, pageRect.height);
          const comp = window.getComputedStyle(pageEl);
          const paddingBottom = parseFloat(comp.paddingBottom) || 94.5;
          const printableBottom = pageRect.bottom - paddingBottom * scaleY;

          let maxBottom = 0;
          for (let k = 0; k < children.length; k++) {
            const b = children[k].getBoundingClientRect().bottom;
            if (b > maxBottom) maxBottom = b;
          }

          if (maxBottom > pageRect.top) {
            return maxBottom > printableBottom + 0.35 * scaleY;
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

  private saveLogicalEndpoint(
    logicalRecords: Array<{
      headEl: HTMLElement;
      parts: Array<{
        el: HTMLElement;
        startOffset: number;
        len: number;
        segments: Array<{ node: Node; start: number; end: number; isBr: boolean }>;
      }>;
      totalLen: number;
    }>,
    container: Node,
    offset: number
  ): { headEl: HTMLElement; charOffset: number } | null {
    // 1. Container bir mantıksal bloğun parçası içindeyse
    for (const rec of logicalRecords) {
      for (const part of rec.parts) {
        if (part.el.contains(container)) {
          const localPos = this.computeCaretGlobalPos(part.el, part.segments, container, offset);
          return {
            headEl: rec.headEl,
            charOffset: part.startOffset + (localPos !== null ? localPos : 0)
          };
        }
      }
    }

    // 2. Container doğrudan .rye-page veya .rye-editable ise (blok silme sonrası) en yakın düzenlenebilir bloğa eşle
    if (container.nodeType === Node.ELEMENT_NODE) {
      const el = container as HTMLElement;
      if (el.classList.contains('rye-page')) {
        const kids = Array.from(el.childNodes);
        for (let k = Math.min(offset, kids.length - 1); k >= 0; k--) {
          const cand = kids[k];
          if (cand && cand.nodeType === Node.ELEMENT_NODE && !this.isLockedNode(cand as Element)) {
            for (const rec of logicalRecords) {
              for (const part of rec.parts) {
                if (part.el === cand) {
                  return {
                    headEl: rec.headEl,
                    charOffset: k < offset ? part.startOffset + part.len : part.startOffset
                  };
                }
              }
            }
          }
        }
        const firstEd = this.getEditableChildren(el)[0];
        if (firstEd) {
          for (const rec of logicalRecords) {
            for (const part of rec.parts) {
              if (part.el === firstEd) {
                return { headEl: rec.headEl, charOffset: part.startOffset };
              }
            }
          }
        }
      }
    }

    return null;
  }

  private resolveLogicalEndpoint(
    headEl: HTMLElement,
    charOffset: number
  ): { node: Node; offset: number } | null {
    if (!headEl.isConnected) return null;

    const splitId = headEl.getAttribute('data-rye-split-id');
    const parts: HTMLElement[] = [headEl];
    if (splitId) {
      const conts = Array.from(
        this.editable.querySelectorAll<HTMLElement>(`[data-rye-split-of="${splitId}"]`)
      );
      conts.forEach((c) => {
        if (c !== headEl) parts.push(c);
      });
    }

    let remaining = Math.max(0, charOffset);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const info = this.collectSplitSegments(part);
      const isLastPart = i === parts.length - 1;
      if (info.totalLen === 0) {
        if (isLastPart) {
          return { node: part, offset: 0 };
        }
        continue;
      }
      if (remaining <= info.totalLen || isLastPart) {
        return this.resolveGlobalPos(info.segments, Math.min(remaining, info.totalLen));
      }
      remaining -= info.totalLen;
    }

    return { node: headEl, offset: 0 };
  }

  /**
   * Tüm sayfaları kanonik yukarıdan-aşağıya akışla düzenler.
   * Önce otomatik bölünmüş parçaları birleştirir, ardından her sayfayı tam kapasiteyle doldurur;
   * böylece yapıştırma/silme sonrasında önceki sayfaların boş kalması veya gereksiz 3-4. sayfa oluşması imkansız hale gelir.
   */
  repaginate(): number {
    if (this.isRepaginating) return this.getPageCount();
    this.isRepaginating = true;

    const scrollArea = this.editable.closest<HTMLElement>('.rye-scroll-area');
    const savedScrollTop = scrollArea ? scrollArea.scrollTop : 0;
    const savedScrollLeft = scrollArea ? scrollArea.scrollLeft : 0;

    try {
      this.ensurePageStructure();

      // 0. Yeni eklenmiş .rye-page-break düğümlerini data-manual-break sayfa sınırına çevir
      let initialPages = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));
      for (let i = 0; i < initialPages.length; i++) {
        const pg = initialPages[i];
        const breakEl = pg.querySelector<HTMLElement>('.rye-page-break');
        if (!breakEl) continue;

        pg.setAttribute('data-manual-break', 'true');
        let nextPg = initialPages[i + 1];
        if (!nextPg) {
          nextPg = this.createNewPage(i + 2);
          this.editable.appendChild(nextPg);
          initialPages.push(nextPg);
        }

        let topBreakOwner: HTMLElement = breakEl;
        while (
          topBreakOwner.parentElement &&
          topBreakOwner.parentElement !== pg &&
          topBreakOwner.parentElement !== this.editable
        ) {
          topBreakOwner = topBreakOwner.parentElement as HTMLElement;
        }

        // Eğer breakEl bir paragrafın içindeyse paragrafın breakEl sonrası kısmını ayır
        if (topBreakOwner !== breakEl && topBreakOwner.parentElement === pg) {
          try {
            const afterRange = document.createRange();
            afterRange.setStartAfter(breakEl);
            afterRange.setEnd(topBreakOwner, topBreakOwner.childNodes.length);
            const afterFrag = afterRange.extractContents();
            if ((afterFrag.textContent && afterFrag.textContent.trim()) || afterFrag.querySelector('img, br, table')) {
              const clonedOwner = topBreakOwner.cloneNode(false) as HTMLElement;
              clonedOwner.removeAttribute('id');
              clonedOwner.appendChild(afterFrag);
              topBreakOwner.after(clonedOwner);
            }
          } catch {}
        }

        let nextSibling: Node | null = topBreakOwner.nextElementSibling;
        const toMove: HTMLElement[] = [];
        while (nextSibling) {
          if (nextSibling.nodeType === Node.ELEMENT_NODE && !this.isLockedNode(nextSibling as Element)) {
            toMove.push(nextSibling as HTMLElement);
          }
          nextSibling = nextSibling.nextSibling;
        }
        for (let m = toMove.length - 1; m >= 0; m--) {
          this.insertEditableBeforeTail(nextPg, toMove[m], true);
        }
        breakEl.remove();
      }

      const sel = window.getSelection();
      const existingEkEditable = this.editable.querySelector<HTMLElement>('[data-rye-ek-icerik-editable="true"]');
      const isEditingEkIcerik = Boolean(
        existingEkEditable && sel && sel.rangeCount > 0 && existingEkEditable.contains(sel.anchorNode)
      );
      const isEkDirty = existingEkEditable?.getAttribute('data-rye-ek-dirty') === '1';

      let savedRawRange: {
        startContainer: Node;
        startOffset: number;
        endContainer: Node;
        endOffset: number;
        collapsed: boolean;
      } | null = null;

      if (sel && sel.rangeCount > 0 && this.editable.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        const r = sel.getRangeAt(0);
        savedRawRange = {
          startContainer: r.startContainer,
          startOffset: r.startOffset,
          endContainer: r.endContainer,
          endOffset: r.endOffset,
          collapsed: r.collapsed
        };
      }

      // 1. Birleştirme öncesi mantıksal blok tablosunu kur ve imleç konumunu kaydet
      let pages = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));
      const isTplActive = Boolean(this.templateSpec && this.templateSpec.enabled);

      interface LogicalRecord {
        headEl: HTMLElement;
        parts: Array<{
          el: HTMLElement;
          startOffset: number;
          len: number;
          segments: Array<{ node: Node; start: number; end: number; isBr: boolean }>;
        }>;
        totalLen: number;
      }

      const logicalRecords: LogicalRecord[] = [];
      const sections: Array<{ blocks: HTMLElement[]; hasManualBreakAfter: boolean }> = [];
      let currentSectionBlocks: HTMLElement[] = [];

      for (let pIdx = 0; pIdx < pages.length; pIdx++) {
        const pg = pages[pIdx];
        const edKids = this.getEditableChildren(pg);
        for (const blk of edKids) {
          const isSplitCont = blk.getAttribute('data-rye-split-cont') === 'true';
          const splitOf = blk.getAttribute('data-rye-split-of');
          const prevRec = logicalRecords.length > 0 ? logicalRecords[logicalRecords.length - 1] : null;
          const prevInSection =
            currentSectionBlocks.length > 0 ? currentSectionBlocks[currentSectionBlocks.length - 1] : null;

          const canAttachTextCont =
            isSplitCont &&
            prevRec &&
            prevInSection === prevRec.headEl &&
            this.isSplittableTextBlock(prevRec.headEl) &&
            this.isSplittableTextBlock(blk) &&
            (!splitOf || prevRec.headEl.getAttribute('data-rye-split-id') === splitOf);

          if (canAttachTextCont && prevRec) {
            const segInfo = this.collectSplitSegments(blk);
            prevRec.parts.push({
              el: blk,
              startOffset: prevRec.totalLen,
              len: segInfo.totalLen,
              segments: segInfo.segments
            });
            prevRec.totalLen += segInfo.totalLen;
          } else if (
            blk.getAttribute('data-rye-split-table') === 'true' &&
            prevInSection &&
            prevInSection.tagName === 'TABLE' &&
            blk.tagName === 'TABLE'
          ) {
            // Tablo devamı birleştirme aşamasında önceki tabloya eklenecek
          } else {
            const segInfo = this.isSplittableTextBlock(blk)
              ? this.collectSplitSegments(blk)
              : { segments: [], totalLen: 0 };
            logicalRecords.push({
              headEl: blk,
              parts: [
                {
                  el: blk,
                  startOffset: 0,
                  len: segInfo.totalLen,
                  segments: segInfo.segments
                }
              ],
              totalLen: segInfo.totalLen
            });
            currentSectionBlocks.push(blk);
          }
        }

        const hasManualBreak = pg.getAttribute('data-manual-break') === 'true' && pIdx < pages.length - 1;
        if (hasManualBreak) {
          sections.push({ blocks: currentSectionBlocks, hasManualBreakAfter: true });
          currentSectionBlocks = [];
        }
      }
      sections.push({ blocks: currentSectionBlocks, hasManualBreakAfter: false });

      let savedLogicalStart: { headEl: HTMLElement; charOffset: number } | null = null;
      let savedLogicalEnd: { headEl: HTMLElement; charOffset: number } | null = null;
      if (savedRawRange && !isEditingEkIcerik) {
        savedLogicalStart = this.saveLogicalEndpoint(
          logicalRecords,
          savedRawRange.startContainer,
          savedRawRange.startOffset
        );
        savedLogicalEnd = savedRawRange.collapsed
          ? savedLogicalStart
          : this.saveLogicalEndpoint(logicalRecords, savedRawRange.endContainer, savedRawRange.endOffset);
      }

      // 2. Ek İçerik ve kilitli şablon alt bloklarını reflow öncesi geçici ayır
      if (existingEkEditable && (isEditingEkIcerik || isEkDirty)) {
        existingEkEditable.remove();
      }
      this.editable.querySelectorAll('.rye-tpl-bottom-block').forEach(el => el.remove());

      // 3. Otomatik bölünmüş paragraf ve tabloları ana bloklarında birleştir
      for (const rec of logicalRecords) {
        if (rec.parts.length > 1) {
          for (let k = 1; k < rec.parts.length; k++) {
            const contEl = rec.parts[k].el;
            while (contEl.firstChild) {
              rec.headEl.appendChild(contEl.firstChild);
            }
            contEl.remove();
          }
        }
        rec.headEl.removeAttribute('data-rye-split-cont');
        rec.headEl.removeAttribute('data-rye-split-space');
        rec.headEl.removeAttribute('data-rye-split-src');
        rec.headEl.removeAttribute('data-rye-split-id');
        rec.headEl.removeAttribute('data-rye-split-of');
        if (this.isSplittableTextBlock(rec.headEl)) {
          this.pruneEmptyInlines(rec.headEl);
          rec.headEl.normalize();
        }
      }

      // Bölünmüş tabloları birleştir
      const splitTables = Array.from(this.editable.querySelectorAll<HTMLTableElement>('table[data-rye-split-table="true"]'));
      splitTables.forEach((contTbl) => {
        let prevTbl: HTMLTableElement | null = null;
        for (const sec of sections) {
          for (const b of sec.blocks) {
            if (b.tagName === 'TABLE') prevTbl = b as HTMLTableElement;
          }
        }
        if (prevTbl && prevTbl !== contTbl) {
          const prevBody = prevTbl.querySelector('tbody') || prevTbl;
          const srcBody = contTbl.querySelector('tbody') || contTbl;
          Array.from(srcBody.children)
            .filter(c => c.tagName === 'TR')
            .forEach(tr => prevBody.appendChild(tr));
          contTbl.remove();
        } else {
          contTbl.removeAttribute('data-rye-split-table');
        }
      });

      // 4. Mevcut .rye-page havuzunu koruyarak 1. sayfadan itibaren yukarıdan-aşağıya tam kapasite doldur
      const pagePool = Array.from(this.editable.querySelectorAll<HTMLElement>(':scope > .rye-page'));
      const acquirePage = (idx: number): HTMLElement => {
        let pg = pagePool[idx];
        if (!pg) {
          pg = this.createNewPage(idx + 1);
          this.editable.appendChild(pg);
          pagePool.push(pg);
        }
        pg.removeAttribute('data-manual-break');
        return pg;
      };

      const page1 = acquirePage(0);
      if (isTplActive && this.templateSpec) {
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
        for (let k = 1; k < pagePool.length; k++) {
          pagePool[k].querySelectorAll(':scope > .rye-tpl-top-block').forEach(el => el.remove());
        }
      } else {
        this.editable.querySelectorAll('[data-rye-locked="true"]').forEach(el => el.remove());
        this.bottomOverflowedToNewPage = false;
      }

      let pageCursor = 0;

      for (let sIdx = 0; sIdx < sections.length; sIdx++) {
        const sec = sections[sIdx];
        let curPage = acquirePage(pageCursor);

        if (sec.blocks.length === 0) {
          const emptyP = document.createElement('p');
          emptyP.innerHTML = '<br>';
          sec.blocks.push(emptyP);
        }

        // Bu bölümdeki tüm blokları curPage'in sonuna sıralı yerleştir
        for (const blk of sec.blocks) {
          this.insertEditableBeforeTail(curPage, blk, false);
        }

        let safety = 0;
        while (this.isPageOverflowing(curPage) && safety < 150) {
          safety++;
          const kids = this.getEditableChildren(curPage);
          if (kids.length === 0) break;

          const printableBottom = this.getPrintableBottom(curPage);
          const scaleY = this.getPageScaleY(curPage);
          const clipTol = 0.35 * scaleY;
          let firstOverflowIdx = -1;

          if (printableBottom !== null) {
            for (let k = 0; k < kids.length; k++) {
              if (kids[k].getBoundingClientRect().bottom > printableBottom + clipTol) {
                firstOverflowIdx = k;
                break;
              }
            }
          } else if (kids.length > 1) {
            firstOverflowIdx = kids.length - 1;
          }

          if (firstOverflowIdx === -1) break;

          const nextPage = acquirePage(pageCursor + 1);

          // firstOverflowIdx sonrasındaki tüm blokları tek seferde nextPage'in başına taşı
          for (let m = kids.length - 1; m > firstOverflowIdx; m--) {
            this.insertEditableBeforeTail(nextPage, kids[m], true);
          }

          const overflowBlock = kids[firstOverflowIdx];
          const obRect =
            typeof overflowBlock.getBoundingClientRect === 'function'
              ? overflowBlock.getBoundingClientRect()
              : null;
          let minLineFitPx = 15 * scaleY;
          try {
            const compLh = parseFloat(window.getComputedStyle(overflowBlock).lineHeight);
            if (!isNaN(compLh) && compLh > 0) {
              minLineFitPx = Math.max(10, compLh * 0.85) * scaleY;
            }
          } catch {}

          let didSplit = false;
          if (
            overflowBlock.tagName === 'TABLE' &&
            (firstOverflowIdx === 0 || (printableBottom !== null && obRect !== null && obRect.top <= printableBottom - 30 * scaleY))
          ) {
            didSplit = this.splitOverflowingTable(curPage, overflowBlock as HTMLTableElement, nextPage);
          } else if (
            this.isSplittableTextBlock(overflowBlock) &&
            (firstOverflowIdx === 0 || (printableBottom !== null && obRect !== null && obRect.top <= printableBottom - minLineFitPx))
          ) {
            didSplit = this.splitOverflowingBlock(curPage, overflowBlock, nextPage);
          }

          if (!didSplit) {
            if (firstOverflowIdx > 0) {
              this.insertEditableBeforeTail(nextPage, overflowBlock, true);
            } else {
              // Tek blok sayfadan uzunsa ve bölünemiyorsa sonsuz döngüye girmemek için bu sayfada bırak
              if (this.getEditableChildren(nextPage).length === 0) {
                break;
              }
            }
          }

          pageCursor++;
          curPage = nextPage;
        }

        if (sec.hasManualBreakAfter) {
          curPage.setAttribute('data-manual-break', 'true');
          pageCursor++;
        }
      }

      // Kullanılmayan fazla sayfaları temizle (en az 1 sayfa kalır)
      const lastBodyPageIdx = Math.max(0, pageCursor);
      for (let p = pagePool.length - 1; p > lastBodyPageIdx; p--) {
        pagePool[p].remove();
        pagePool.pop();
      }

      // 5. Kilitli Şablon Alt Bloğu (İmza / Ekler / Dağıtım / Olur) Bölüm Bazlı Akış & Taşma Kontrolü
      pages = pagePool;
      this.bottomOverflowedToNewPage = false;

      if (isTplActive && this.templateSpec && this.templateSpec.bottomHtml.trim() && pages.length > 0) {
        const bottomSections = this.splitBottomSections(this.templateSpec.bottomHtml);
        let targetPage = pages[pages.length - 1];

        for (let secIdx = 0; secIdx < bottomSections.length; secIdx++) {
          const section = bottomSections[secIdx];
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
          if (secIdx === bottomSections.length - 1) {
            sectionBlock.classList.add('rye-tpl-bottom-last');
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
          badge.textContent = totalPages > 1 ? `${pageNum}/${totalPages}` : '';
        }
      });

      // 7. İmleç / seçim konumunu mantıksal karakter ofsetinden geri yükle
      let restoredRange: Range | null = null;
      if (sel && savedRawRange) {
        if (!isEditingEkIcerik && savedLogicalStart) {
          const startPt = this.resolveLogicalEndpoint(savedLogicalStart.headEl, savedLogicalStart.charOffset);
          const endPt =
            savedRawRange.collapsed || !savedLogicalEnd
              ? startPt
              : this.resolveLogicalEndpoint(savedLogicalEnd.headEl, savedLogicalEnd.charOffset);
          if (startPt && endPt && startPt.node.isConnected && endPt.node.isConnected) {
            try {
              const range = document.createRange();
              range.setStart(startPt.node, startPt.offset);
              range.setEnd(endPt.node, endPt.offset);
              if (savedRawRange.collapsed) {
                range.collapse(true);
              }
              sel.removeAllRanges();
              sel.addRange(range);
              restoredRange = range;
            } catch {}
          }
        }

        if (!restoredRange && savedRawRange.startContainer.isConnected && savedRawRange.endContainer.isConnected) {
          try {
            const range = document.createRange();
            const maxStart = savedRawRange.startContainer.nodeType === Node.TEXT_NODE
              ? (savedRawRange.startContainer.textContent?.length || 0)
              : savedRawRange.startContainer.childNodes.length;
            const maxEnd = savedRawRange.endContainer.nodeType === Node.TEXT_NODE
              ? (savedRawRange.endContainer.textContent?.length || 0)
              : savedRawRange.endContainer.childNodes.length;

            range.setStart(savedRawRange.startContainer, Math.min(savedRawRange.startOffset, maxStart));
            range.setEnd(savedRawRange.endContainer, Math.min(savedRawRange.endOffset, maxEnd));
            if (savedRawRange.collapsed) {
              range.collapse(true);
            }
            sel.removeAllRanges();
            sel.addRange(range);
            restoredRange = range;
          } catch {}
        }
      }

      // 8. Scroll kaymasını engelle; yalnızca imleç yeni bir sayfaya geçtiyse görünür alanda tut
      if (scrollArea) {
        scrollArea.scrollTop = savedScrollTop;
        scrollArea.scrollLeft = savedScrollLeft;
        if (restoredRange && restoredRange.collapsed && document.activeElement === this.editable) {
          try {
            const caretRect = restoredRange.getBoundingClientRect();
            const saRect = scrollArea.getBoundingClientRect();
            if (caretRect.height > 0 && saRect.height > 0) {
              if (caretRect.bottom > saRect.bottom - 24) {
                scrollArea.scrollTop += caretRect.bottom - (saRect.bottom - 40);
              } else if (caretRect.top < saRect.top + 24) {
                scrollArea.scrollTop -= (saRect.top + 40) - caretRect.top;
              }
            }
          } catch {}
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

  private isCaretAtTrueBlockEdge(block: HTMLElement, range: Range, edge: 'start' | 'end'): boolean {
    if (!range.collapsed || !block.contains(range.startContainer)) return false;
    try {
      const testRange = document.createRange();
      testRange.selectNodeContents(block);
      if (edge === 'start') {
        testRange.setEnd(range.startContainer, range.startOffset);
      } else {
        testRange.setStart(range.endContainer, range.endOffset);
      }
      if (testRange.toString().replace(/[\u200B\uFEFF]/g, '').length > 0) {
        return false;
      }
      const frag = testRange.cloneContents();
      return !frag.querySelector('img, table, hr');
    } catch {
      return false;
    }
  }

  private handleBackspace(e: KeyboardEvent): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;

    const range = sel.getRangeAt(0);
    const anchor = range.startContainer;
    if (!anchor) return;

    const currentBlock = anchor.nodeType === Node.ELEMENT_NODE
      ? (anchor as HTMLElement)
      : anchor.parentElement;

    if (!currentBlock || currentBlock.closest('[data-rye-ek-icerik-editable="true"]')) return;

    const currentPage = currentBlock.closest('.rye-page') as HTMLElement;
    if (!currentPage) return;

    const pageNum = parseInt(currentPage.getAttribute('data-page') || '1', 10);
    if (pageNum <= 1) return;

    let topBlock: HTMLElement | null = currentBlock;
    while (topBlock && topBlock.parentElement !== currentPage && topBlock.parentElement !== this.editable) {
      topBlock = topBlock.parentElement;
    }

    if (!topBlock || topBlock.parentElement !== currentPage) return;

    const firstContentBlock = this.getEditableChildren(currentPage)[0];
    // KRİTİK: sel.anchorOffset === 0 iç içe <span> başında da 0 olduğu için gerçek blok başlangıcını doğrula!
    if (topBlock !== firstContentBlock || !this.isCaretAtTrueBlockEdge(topBlock, range, 'start')) {
      return;
    }

    const prevPage = currentPage.previousElementSibling as HTMLElement;
    if (!prevPage || !prevPage.classList.contains('rye-page')) return;

    const prevContentChildren = this.getEditableChildren(prevPage);
    const lastBlockPrev = prevContentChildren[prevContentChildren.length - 1] as HTMLElement | undefined;
    if (!lastBlockPrev) return;

    e.preventDefault();
    prevPage.removeAttribute('data-manual-break');

    if (topBlock.getAttribute('data-rye-split-cont') === 'true' && this.isSplittableTextBlock(lastBlockPrev)) {
      // Otomatik bölünmüş paragrafın başındayken Backspace önceki sayfanın son karakterini silmeli
      const prevInfo = this.collectSplitSegments(lastBlockPrev);
      if (prevInfo.totalLen > 0) {
        const delStart = this.resolveGlobalPos(prevInfo.segments, prevInfo.totalLen - 1);
        const delEnd = this.resolveGlobalPos(prevInfo.segments, prevInfo.totalLen);
        if (delStart && delEnd) {
          try {
            const delRange = document.createRange();
            delRange.setStart(delStart.node, delStart.offset);
            delRange.setEnd(delEnd.node, delEnd.offset);
            delRange.deleteContents();
          } catch {}
        }
      }
      const afterDelInfo = this.collectSplitSegments(lastBlockPrev);
      const caretPt = this.resolveGlobalPos(afterDelInfo.segments, afterDelInfo.totalLen);
      if (caretPt) {
        const newR = document.createRange();
        newR.setStart(caretPt.node, caretPt.offset);
        newR.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newR);
      }
      this.repaginate();
      this.editable.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    // Ayrı bir paragrafın başındayken Backspace iki paragrafı birleşim noktasında birleştirmeli
    const prevInfo = this.collectSplitSegments(lastBlockPrev);
    const joinOffset = prevInfo.totalLen;

    if ((topBlock.textContent || '').trim() === '' && !topBlock.querySelector('img, table')) {
      topBlock.remove();
    } else if (this.isSplittableTextBlock(lastBlockPrev) && this.isSplittableTextBlock(topBlock)) {
      const onlyBr = lastBlockPrev.children.length === 1 && lastBlockPrev.children[0].tagName === 'BR' && !lastBlockPrev.textContent;
      if (onlyBr) {
        lastBlockPrev.innerHTML = '';
      }
      while (topBlock.firstChild) {
        lastBlockPrev.appendChild(topBlock.firstChild);
      }
      topBlock.remove();
    } else {
      this.insertEditableBeforeTail(prevPage, topBlock, false);
    }

    const mergedInfo = this.collectSplitSegments(lastBlockPrev);
    const joinPt = mergedInfo.totalLen > 0
      ? this.resolveGlobalPos(mergedInfo.segments, Math.min(joinOffset, mergedInfo.totalLen))
      : { node: lastBlockPrev, offset: 0 };

    if (joinPt) {
      try {
        const newR = document.createRange();
        newR.setStart(joinPt.node, joinPt.offset);
        newR.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newR);
      } catch {}
    }

    this.repaginate();
    this.editable.dispatchEvent(new Event('input', { bubbles: true }));
  }

  private handleDelete(e: KeyboardEvent): void {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;

    const range = sel.getRangeAt(0);
    const anchor = range.endContainer;
    if (!anchor) return;

    const currentBlock = anchor.nodeType === Node.ELEMENT_NODE
      ? (anchor as HTMLElement)
      : anchor.parentElement;

    if (!currentBlock || currentBlock.closest('[data-rye-ek-icerik-editable="true"]')) return;

    const currentPage = currentBlock.closest('.rye-page') as HTMLElement;
    if (!currentPage) return;

    const nextPage = currentPage.nextElementSibling as HTMLElement | null;
    if (!nextPage || !nextPage.classList.contains('rye-page')) return;

    let topBlock: HTMLElement | null = currentBlock;
    while (topBlock && topBlock.parentElement !== currentPage && topBlock.parentElement !== this.editable) {
      topBlock = topBlock.parentElement;
    }
    if (!topBlock || topBlock.parentElement !== currentPage) return;

    const curEditables = this.getEditableChildren(currentPage);
    const lastContentBlock = curEditables[curEditables.length - 1];
    if (topBlock !== lastContentBlock || !this.isCaretAtTrueBlockEdge(topBlock, range, 'end')) {
      return;
    }

    const firstNextBlock = this.getEditableChildren(nextPage)[0];
    if (!firstNextBlock) return;

    e.preventDefault();
    currentPage.removeAttribute('data-manual-break');

    const curInfo = this.collectSplitSegments(topBlock);
    const joinOffset = curInfo.totalLen;

    if (firstNextBlock.getAttribute('data-rye-split-cont') === 'true' && this.isSplittableTextBlock(topBlock)) {
      const nextInfo = this.collectSplitSegments(firstNextBlock);
      if (nextInfo.totalLen > 0) {
        const delStart = this.resolveGlobalPos(nextInfo.segments, 0);
        const delEnd = this.resolveGlobalPos(nextInfo.segments, 1);
        if (delStart && delEnd) {
          try {
            const delRange = document.createRange();
            delRange.setStart(delStart.node, delStart.offset);
            delRange.setEnd(delEnd.node, delEnd.offset);
            delRange.deleteContents();
          } catch {}
        }
      }
    } else if (this.isSplittableTextBlock(topBlock) && this.isSplittableTextBlock(firstNextBlock)) {
      const onlyBr = topBlock.children.length === 1 && topBlock.children[0].tagName === 'BR' && !topBlock.textContent;
      if (onlyBr) {
        topBlock.innerHTML = '';
      }
      if ((firstNextBlock.textContent || '').trim() === '' && !firstNextBlock.querySelector('img, table')) {
        firstNextBlock.remove();
      } else {
        while (firstNextBlock.firstChild) {
          topBlock.appendChild(firstNextBlock.firstChild);
        }
        firstNextBlock.remove();
      }
    }

    const updatedInfo = this.collectSplitSegments(topBlock);
    const caretPt = updatedInfo.totalLen > 0
      ? this.resolveGlobalPos(updatedInfo.segments, Math.min(joinOffset, updatedInfo.totalLen))
      : { node: topBlock, offset: 0 };
    if (caretPt) {
      try {
        const newR = document.createRange();
        newR.setStart(caretPt.node, caretPt.offset);
        newR.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newR);
      } catch {}
    }

    this.repaginate();
    this.editable.dispatchEvent(new Event('input', { bubbles: true }));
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
   * Editörün iç HiQPdf kalibrasyon stillerinin (letter-spacing: -0.0375em / word-spacing: -0.0156em
   * veya tarayıcının hesapladığı negatif px karşılıklarının) kopyala-yapıştır veya contenteditable
   * satır birleştirmesiyle belge HTML'ine sızmasını temizler.
   */
  private stripCalibrationInlineStyles(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>('[style]').forEach((el) => {
      const ls = (el.style.letterSpacing || '').trim().toLowerCase();
      if (/^-(?:0\.\d+|[1-4](?:\.\d+)?)(?:px|em|pt)$/.test(ls)) {
        el.style.removeProperty('letter-spacing');
      }
      const ws = (el.style.wordSpacing || '').trim().toLowerCase();
      if (/^-(?:0\.\d+|[1-4](?:\.\d+)?)(?:px|em|pt)$/.test(ws)) {
        el.style.removeProperty('word-spacing');
      }
      if (!el.getAttribute('style')?.trim()) {
        el.removeAttribute('style');
      }
    });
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
          el.removeAttribute('data-rye-split-src');
          el.removeAttribute('data-rye-split-id');
          el.removeAttribute('data-rye-split-of');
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

    this.stripCalibrationInlineStyles(result);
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
    this.stripCalibrationInlineStyles(page1);
    this.editable.appendChild(page1);
    this.repaginate();
  }
}
