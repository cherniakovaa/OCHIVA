import { ApiError } from '../../api/errors'

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
type Message = {
  node: HTMLSpanElement
  invalid: string | null
  describedBy: string | null
}

const errors = new WeakMap<HTMLElement, Message>()
let nextId = 0

function isField(element: Element): element is Field {
  return element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement
}

function errorText(field: Field) {
  const validity = field.validity
  if (validity.valid) return ''
  if (validity.valueMissing) {
    if (field.dataset.requiredMessage) return field.dataset.requiredMessage
    if (field instanceof HTMLSelectElement) return 'Please select an option.'
    if (field.type === 'email') return 'Please enter an email address.'
    if (field.type === 'checkbox') return 'Please check this box.'
    return 'This field is required.'
  }
  if (validity.typeMismatch && field.type === 'email') return 'Enter a valid email address.'
  if (validity.typeMismatch && field.type === 'url') return 'Enter a valid URL.'
  if (validity.patternMismatch) return field.dataset.patternMessage || 'Use the requested format.'
  if (validity.tooShort) return `Enter at least ${(field as HTMLInputElement).minLength} characters.`
  if (validity.tooLong) return `Enter no more than ${(field as HTMLInputElement).maxLength} characters.`
  if (validity.rangeUnderflow) return `Enter a value no lower than ${(field as HTMLInputElement).min}.`
  if (validity.rangeOverflow) return `Enter a value no higher than ${(field as HTMLInputElement).max}.`
  if (validity.stepMismatch) return 'Enter a value in the allowed increments.'
  if (validity.badInput) return field.type === 'number' ? 'Enter a valid number.' : 'Enter a valid date or time.'
  return field.dataset.invalidMessage || 'Check this value and try again.'
}

function describe(field: HTMLElement, message: string) {
  const current = errors.get(field)
  if (current) { current.node.textContent = message; return }
  const node = document.createElement('span')
  node.id = `ochiva-field-feedback-${++nextId}`
  node.className = 'field-feedback'
  node.setAttribute('role', 'alert')
  node.textContent = message
  field.insertAdjacentElement('afterend', node)
  const invalid = field.getAttribute('aria-invalid')
  const describedBy = field.getAttribute('aria-describedby')
  field.setAttribute('aria-invalid', 'true')
  field.setAttribute('aria-describedby', [describedBy, node.id].filter(Boolean).join(' '))
  errors.set(field, { node, invalid, describedBy })
}

export function clearFieldFeedback(field: HTMLElement) {
  const current = errors.get(field)
  if (!current) return
  const { node, invalid, describedBy } = current
  node.remove()
  if (field.getAttribute('aria-invalid') === 'true') {
    if (invalid === null) field.removeAttribute('aria-invalid')
    else field.setAttribute('aria-invalid', invalid)
  }
  const remaining = field.getAttribute('aria-describedby')?.split(/\s+/).filter(value => value && value !== node.id).join(' ')
  if (remaining) field.setAttribute('aria-describedby', remaining)
  else if (describedBy === '') field.setAttribute('aria-describedby', '')
  else field.removeAttribute('aria-describedby')
  errors.delete(field)
}

export function updateFieldFeedback(target: EventTarget) {
  if (!(target instanceof HTMLElement) || !errors.has(target)) return
  const message = isField(target) && target.willValidate ? errorText(target) : ''
  if (message) describe(target, message)
  else clearFieldFeedback(target)
}

export function validateForm(form: HTMLFormElement) {
  let first: HTMLElement | undefined
  for (const element of Array.from(form.elements)) {
    if (!(element instanceof HTMLElement) || element.matches(':disabled')) continue
    const message = isField(element) && element.willValidate
      ? errorText(element)
      : element.dataset.required === 'true' && !element.dataset.value
        ? element.dataset.requiredMessage || 'This field is required.'
        : ''
    if (message) {
      const describedBy = element.getAttribute('aria-describedby')?.split(/\s+/) ?? []
      const hasFieldMessage = describedBy.some(id => document.getElementById(id)?.classList.contains('field-error'))
      if (!hasFieldMessage) describe(element, message)
      first ??= element
    } else if (isField(element) || element.dataset.required === 'true') {
      clearFieldFeedback(element)
    }
  }
  first?.focus()
  return !first
}

export function showFieldFeedback(form: HTMLFormElement, name: string, message: string) {
  const field = [...Array.from(form.elements), ...form.querySelectorAll<HTMLElement>('[data-field]')]
    .find(element => element instanceof HTMLElement && (
      (isField(element) && element.name === name && element.type !== 'hidden')
      || element.dataset.field === name
    ))
  if (!(field instanceof HTMLElement)) return false
  describe(field, message)
  if (field.matches(':disabled')) window.requestAnimationFrame(() => field.focus())
  else field.focus()
  return true
}

export function showApiFieldFeedback(form: HTMLFormElement, reason: unknown) {
  if (!(reason instanceof ApiError) || !reason.fields.length) return false
  const seen = new Set<string>()
  let mapped = false
  let unmapped = false
  for (const { field, message } of [...reason.fields].reverse()) {
    if (seen.has(field)) continue
    seen.add(field)
    if (showFieldFeedback(form, field, message)) mapped = true
    else unmapped = true
  }
  return mapped && !unmapped
}
