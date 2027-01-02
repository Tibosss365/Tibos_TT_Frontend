// Ticket text, emails and comments are written by other people. Anything shown as
// HTML goes through here first, so it can format text but never run code.
import DOMPurify from 'dompurify'

const OPTIONS = {
  ADD_ATTR: ['target'],
  // Not needed in a message, and able to restyle the app or imitate a login form
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option'],
}

DOMPurify.addHook('afterSanitizeAttributes', node => {
  if (node.tagName === 'A' && node.hasAttribute('target')) node.setAttribute('rel', 'noopener noreferrer')
})

export const safeHtml = (html) => DOMPurify.sanitize(html || '', OPTIONS)
