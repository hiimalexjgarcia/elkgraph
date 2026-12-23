export interface GraphToolbarOverflowOptions {
  toolbar: HTMLElement
  toggleButton: HTMLButtonElement
  menu: HTMLElement
  onOpenChange?: (open: boolean) => void
}

function isDivider(element: HTMLElement): boolean {
  return element.classList.contains('graph-toolbar__divider')
}

function isPrimary(element: HTMLElement): boolean {
  return element.dataset.toolbarPriority === 'primary'
}

/**
 * Priority+ overflow controller for `.graph-toolbar`.
 *
 * Keeps primary controls visible on a single row and moves secondary items
 * right-to-left into the sibling overflow popover when space runs out. Live
 * DOM nodes are moved so all event listeners, `<select>` values, disabled
 * states, and ARIA attributes stay intact.
 */
export class GraphToolbarOverflow {
  private readonly toolbar: HTMLElement
  private readonly toggleButton: HTMLButtonElement
  private readonly menu: HTMLElement
  private readonly onOpenChange?: (open: boolean) => void
  private managedItems: HTMLElement[] = []
  private resizeObserver?: ResizeObserver
  private mutationObserver?: MutationObserver
  private listeners?: AbortController
  private syncing = false
  private mounted = false
  private disposed = false

  constructor(options: GraphToolbarOverflowOptions) {
    this.toolbar = options.toolbar
    this.toggleButton = options.toggleButton
    this.menu = options.menu
    this.onOpenChange = options.onOpenChange
  }

  get isOpen(): boolean {
    return !this.menu.hidden
  }

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph toolbar overflow controller')
    }
    if (this.mounted) {
      return
    }
    this.mounted = true
    this.toolbar.classList.add('graph-toolbar--overflow')

    this.managedItems = this.collectDirectChildren()
    this.listeners = new AbortController()
    const { signal } = this.listeners

    this.toggleButton.addEventListener('click', () => {
      if (this.isOpen) {
        this.close()
      } else {
        this.open()
      }
    }, { signal })

    this.menu.addEventListener('click', (event) => {
      const target = event.target
      if (typeof Element === 'undefined' || !(target instanceof Element)) {
        return
      }
      const button = target.closest('button')
      if (button && this.menu.contains(button) && !button.disabled) {
        this.close()
      }
    }, { signal })

    if (typeof document !== 'undefined') {
      document.addEventListener('pointerdown', (event) => {
        if (!this.isOpen) {
          return
        }
        const target = event.target
        if (typeof Node !== 'undefined' && target instanceof Node) {
          if (this.menu.contains(target) || this.toggleButton.contains(target)) {
            return
          }
        }
        this.close(false)
      }, { signal })

      document.addEventListener('keydown', (event) => {
        if (this.isOpen && event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          this.close(true)
        }
      }, { capture: true, signal })
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => this.sync(), { signal })
      window.addEventListener('scroll', () => {
        if (this.isOpen) {
          this.positionMenu()
        }
      }, { capture: true, passive: true, signal })
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.sync())
      this.resizeObserver.observe(this.toolbar)
    }

    if (typeof MutationObserver !== 'undefined') {
      this.mutationObserver = new MutationObserver((records) => this.handleMutations(records))
      this.mutationObserver.observe(this.toolbar, { childList: true })
    }

    this.sync()
  }

  open(): void {
    if (this.disposed || this.toggleButton.hidden || this.menu.children.length === 0) {
      return
    }
    if (this.isOpen) {
      this.positionMenu()
      return
    }
    this.menu.hidden = false
    this.menu.classList.add('show')
    this.toggleButton.setAttribute('aria-expanded', 'true')
    this.toggleButton.classList.add('active')
    this.positionMenu()
    this.onOpenChange?.(true)

    const firstFocusable = this.menu.querySelector<HTMLElement>(
      'button:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
    )
    firstFocusable?.focus()
  }

  close(restoreFocus = false): void {
    const wasOpen = this.isOpen
    if (!wasOpen && this.menu.hidden) {
      return
    }
    this.menu.hidden = true
    this.menu.classList.remove('show')
    this.toggleButton.setAttribute('aria-expanded', 'false')
    this.toggleButton.classList.remove('active')
    if (wasOpen) {
      this.onOpenChange?.(false)
    }
    if (restoreFocus && this.toggleButton.isConnected && !this.toggleButton.hidden) {
      this.toggleButton.focus()
    }
  }

  sync(): void {
    if (this.disposed || this.syncing) {
      return
    }
    this.syncing = true
    try {
      this.managedItems = this.managedItems.filter((item) => item.isConnected || item.parentElement === this.toolbar || item.parentElement === this.menu)
      this.restoreAllItems()
      this.toggleButton.hidden = true

      if (!this.isOverflowing()) {
        this.close(false)
        this.cleanupDividers(this.toolbar, this.toggleButton)
        return
      }

      this.toggleButton.hidden = false
      for (let i = this.managedItems.length - 1; i >= 0; i -= 1) {
        if (!this.isOverflowing()) {
          break
        }
        const item = this.managedItems[i]
        if (isPrimary(item)) {
          continue
        }
        this.menu.insertBefore(item, this.menu.firstChild)
      }

      this.cleanupDividers(this.toolbar, this.toggleButton)
      this.cleanupDividers(this.menu)

      if (this.menu.children.length === 0) {
        this.toggleButton.hidden = true
        this.close(false)
      } else if (this.isOpen) {
        this.positionMenu()
      }
    } finally {
      this.syncing = false
    }
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.close(false)
    this.resizeObserver?.disconnect()
    this.resizeObserver = undefined
    this.mutationObserver?.disconnect()
    this.mutationObserver = undefined
    this.listeners?.abort()
    this.listeners = undefined
    this.syncing = true
    try {
      this.restoreAllItems()
      this.toggleButton.hidden = true
    } finally {
      this.syncing = false
    }
    this.toolbar.classList.remove('graph-toolbar--overflow')
    this.managedItems = []
  }

  private collectDirectChildren(): HTMLElement[] {
    return Array.from(this.toolbar.children).filter(
      (child): child is HTMLElement =>
        child !== this.toggleButton
        && child !== this.menu
        && typeof HTMLElement !== 'undefined'
        && child instanceof HTMLElement,
    )
  }

  private restoreAllItems(): void {
    for (const item of this.managedItems) {
      if (item.dataset.overflowHidden === 'true') {
        item.hidden = false
        delete item.dataset.overflowHidden
      }
      if (item.parentElement !== this.toolbar) {
        this.toolbar.insertBefore(item, this.toggleButton)
      } else {
        this.toolbar.insertBefore(item, this.toggleButton)
      }
    }
  }

  private isOverflowing(): boolean {
    return this.toolbar.scrollWidth > this.toolbar.clientWidth + 1
  }

  private cleanupDividers(container: HTMLElement, exclude?: HTMLElement): void {
    const items = Array.from(container.children).filter(
      (child): child is HTMLElement =>
        child !== exclude
        && typeof HTMLElement !== 'undefined'
        && child instanceof HTMLElement,
    )

    const isVisible = (el: HTMLElement): boolean =>
      !el.hidden || el.dataset.overflowHidden === 'true'

    const visibleItems = items.filter((el) => isVisible(el))
    for (const el of visibleItems) {
      if (el.dataset.overflowHidden === 'true') {
        el.hidden = false
        delete el.dataset.overflowHidden
      }
    }

    // Hide leading dividers, trailing dividers, and consecutive dividers.
    let seenNonDivider = false
    let previousWasDivider = false
    for (const el of visibleItems) {
      if (isDivider(el)) {
        if (!seenNonDivider || previousWasDivider) {
          el.hidden = true
          el.dataset.overflowHidden = 'true'
        } else {
          previousWasDivider = true
        }
      } else {
        seenNonDivider = true
        previousWasDivider = false
      }
    }

    for (let i = visibleItems.length - 1; i >= 0; i -= 1) {
      const el = visibleItems[i]
      if (el.hidden) {
        continue
      }
      if (isDivider(el)) {
        el.hidden = true
        el.dataset.overflowHidden = 'true'
      } else {
        break
      }
    }
  }

  private handleMutations(records: MutationRecord[]): void {
    if (this.syncing || this.disposed) {
      return
    }
    let changed = false
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (
          typeof HTMLElement === 'undefined'
          || !(node instanceof HTMLElement)
          || node === this.toggleButton
          || node === this.menu
          || this.managedItems.includes(node)
        ) {
          continue
        }
        changed = true
        this.insertManagedItem(node)
      }
      for (const node of Array.from(record.removedNodes)) {
        if (typeof HTMLElement === 'undefined' || !(node instanceof HTMLElement)) {
          continue
        }
        if (node.parentElement === this.menu || node.parentElement === this.toolbar) {
          continue
        }
        const index = this.managedItems.indexOf(node)
        if (index !== -1) {
          this.managedItems.splice(index, 1)
          changed = true
        }
      }
    }
    if (changed) {
      this.sync()
    }
  }

  private insertManagedItem(node: HTMLElement): void {
    const children = Array.from(this.toolbar.children)
    const domIndex = children.indexOf(node)
    const toggleIndex = children.indexOf(this.toggleButton)

    // External integrations (e.g., demo `#show-markdown`) fall back to
    // `toolbar.appendChild()` when `#show-graph` is currently inside the menu.
    // Re-insert them semantically before `toggleButton` and right after
    // `show-graph` (or before `toggle-shortcuts`).
    if (toggleIndex !== -1 && domIndex > toggleIndex) {
      const showGraphIdx = this.managedItems.findIndex((el) => el.dataset.graphRole === 'show-graph')
      const shortcutsIdx = this.managedItems.findIndex((el) => el.dataset.graphRole === 'toggle-shortcuts')
      if (showGraphIdx !== -1) {
        this.managedItems.splice(showGraphIdx + 1, 0, node)
      } else if (shortcutsIdx !== -1) {
        this.managedItems.splice(shortcutsIdx, 0, node)
      } else {
        this.managedItems.push(node)
      }
      return
    }

    const nextSibling = node.nextElementSibling
    if (nextSibling instanceof HTMLElement) {
      const nextManagedIdx = this.managedItems.indexOf(nextSibling)
      if (nextManagedIdx !== -1) {
        this.managedItems.splice(nextManagedIdx, 0, node)
        return
      }
    }
    const prevSibling = node.previousElementSibling
    if (prevSibling instanceof HTMLElement) {
      const prevManagedIdx = this.managedItems.indexOf(prevSibling)
      if (prevManagedIdx !== -1) {
        this.managedItems.splice(prevManagedIdx + 1, 0, node)
        return
      }
    }
    this.managedItems.push(node)
  }

  private positionMenu(): void {
    if (typeof window === 'undefined') {
      return
    }
    const toggleRect = this.toggleButton.getBoundingClientRect()
    this.menu.style.position = 'fixed'
    this.menu.style.zIndex = '1070'
    const top = Math.max(8, toggleRect.bottom + 6)
    this.menu.style.top = `${top}px`
    this.menu.style.maxHeight = `${Math.max(160, window.innerHeight - top - 12)}px`

    const menuRect = this.menu.getBoundingClientRect()
    const margin = 8
    const left = Math.max(
      margin,
      Math.min(toggleRect.right - menuRect.width, window.innerWidth - menuRect.width - margin),
    )
    this.menu.style.left = `${left}px`
  }
}
