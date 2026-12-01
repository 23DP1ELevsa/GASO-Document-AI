// Mirrors AccountController::passwordRules and Laravel's required string check.
export const passwordMinimum = 12
export const passwordMaximum = 1024
export const characterCount = (value) => Array.from(value).length
// eslint-disable-next-line no-control-regex
export const phpTrim = (value) => value.replace(/^[\x00\t\n\v\r ]+|[\x00\t\n\v\r ]+$/g, '')
