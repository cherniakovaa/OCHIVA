import { useEffect, useId, useRef } from 'react'

export default function ConfirmDialog({ title, description, confirmLabel, onCancel, onConfirm }: {
  title: string
  description: string
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    const element = dialog.current
    const previous = document.activeElement
    if (element && !element.open) element.showModal()
    cancel.current?.focus()
    return () => {
      if (element?.open) element.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  return <dialog ref={dialog} className="project-dialog ochiva-confirm" aria-labelledby={id} aria-describedby={id + '-description'}
    onCancel={event => { event.preventDefault(); onCancel() }}>
    <h2 id={id}>{title}</h2>
    <p id={id + '-description'}>{description}</p>
    <div className="dialog-actions">
      <button ref={cancel} type="button" className="button button-outline" onClick={onCancel}>Cancel</button>
      <button type="button" className="button button-danger" onClick={onConfirm}>{confirmLabel}</button>
    </div>
  </dialog>
}
