declare module 'bootstrap/js/dist/modal' {
  class Modal {
    static getOrCreateInstance(element: Element): Modal
    show(): void
    hide(): void
    dispose(): void
  }
  export default Modal
}
