import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'

interface ModalProps {
  id?: string
  titleId: string
  dismiss: () => void
  children: ReactNode
}

export default function Modal({ id, titleId, dismiss, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog ref={ref} id={id} className="modal open" aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); dismiss() }}
      onClick={event => { if (event.target === event.currentTarget) { dismiss() } }}>
      {children}
    </dialog>
  )
}
