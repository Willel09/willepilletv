// TVs (Tizen): focusing a text field with the remote opens the on-screen keyboard at once, so just moving past a field
// (arrows, or a screen that focuses its first field) throws the keyboard up. Here a field is read-only while it only has
// focus, which keeps the keyboard away; OK (Enter) on it makes it editable and brings the keyboard up. When focus leaves
// (or Enter commits) it locks again.
const TEXT = 'input:not([type]), input[type=text], input[type=search], input[type=url], input[type=email], input[type=password], input[type=number], textarea'
type Field = HTMLInputElement | HTMLTextAreaElement

const isField = (el: unknown): el is Field => el instanceof HTMLElement && el.matches(TEXT)

export function initTvInputs() {
  let switching = false
  const lock = (el: Field) => {
    if (el.dataset.tvEdit || el.dataset.tvLock) return
    if (el.readOnly) return void (el.dataset.tvOwn = '1') // read-only for its own reasons (e.g. a chosen file): left alone
    el.readOnly = true
    el.dataset.tvLock = '1'
  }
  const edit = (el: Field) => {
    switching = true
    el.readOnly = false
    el.dataset.tvEdit = '1'
    delete el.dataset.tvLock
    // focus again: the keyboard opens when an editable field gets focus
    el.blur()
    el.focus()
    try {
      el.setSelectionRange(el.value.length, el.value.length)
    } catch {
      /* number fields have no caret */
    }
    switching = false
  }
  const onFocus = (e: FocusEvent) => isField(e.target) && lock(e.target)
  const onOut = (e: FocusEvent) => {
    const el = e.target
    if (switching || !isField(el) || !el.dataset.tvEdit) return
    delete el.dataset.tvEdit
    el.dataset.tvLock = '1'
    el.readOnly = true
  }
  const onKey = (e: KeyboardEvent) => {
    const el = document.activeElement
    if (e.key !== 'Enter' || !isField(el) || !el.dataset.tvLock) return
    e.preventDefault()
    e.stopImmediatePropagation()
    edit(el)
  }
  const onClick = (e: MouseEvent) => isField(e.target) && (e.target as Field).dataset.tvLock && edit(e.target as Field)
  // fields that appear already locked, so nothing can focus one with the keyboard still able to open
  const mark = (n: Node) => {
    if (!(n instanceof HTMLElement)) return
    if (isField(n)) lock(n)
    n.querySelectorAll<Field>(TEXT).forEach(lock)
  }
  const mo = new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(mark)))
  mo.observe(document.body, { childList: true, subtree: true })
  document.querySelectorAll<Field>(TEXT).forEach(lock)
  window.addEventListener('focusin', onFocus, true)
  window.addEventListener('focusout', onOut, true)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('click', onClick, true)
  return () => {
    mo.disconnect()
    window.removeEventListener('focusin', onFocus, true)
    window.removeEventListener('focusout', onOut, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('click', onClick, true)
  }
}
