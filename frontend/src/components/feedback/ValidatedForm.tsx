import { type ComponentPropsWithoutRef, useEffect, useRef } from 'react'
import { clearFieldFeedback, updateFieldFeedback, validateForm } from './formValidation'

type Props = Omit<ComponentPropsWithoutRef<'form'>, 'noValidate'>

export default function ValidatedForm({ onSubmit, onInputCapture, onChangeCapture, ...props }: Props) {
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const form = formRef.current
    return () => {
      form?.querySelectorAll<HTMLElement>('[aria-invalid]').forEach(clearFieldFeedback)
    }
  }, [])

  return <form {...props} ref={formRef} noValidate
    onSubmit={event => {
      if (!validateForm(event.currentTarget)) {
        event.preventDefault()
        return
      }
      onSubmit?.(event)
    }}
    onInputCapture={event => {
      updateFieldFeedback(event.target)
      onInputCapture?.(event)
    }}
    onChangeCapture={event => {
      updateFieldFeedback(event.target)
      onChangeCapture?.(event)
    }}
  />
}
