import type { T } from '../core/types'
import { uid } from '../core/time.ts'
import { fileDetails } from './libraryFile.ts'
import { formatForName } from './libraryFormats.ts'

// Original bilingual lesson review with two questions and blank answer lines.
// This minimal DOCX has no student data, metadata, images or external links.
const sample =
  'UEsDBBQAAAAIAAAAIVwXmADX6wAAALIBAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbH1QyU4DMQy98xWRr2gmAweEUKc9sByBQ/kA' +
  'K/HMRM2mOC3t3+NpoQdUONpvs99itQ9e7aiwS7GHm7YDRdEk6+LYw8f6pbkHxRWjRZ8i9XAghtXyarE+ZGIl4sg9TLXmB63ZTBSQ' +
  '25QpCjKkErDKWEad0WxwJH3bdXfapFgp1qbOHiBmTzTg1lf1vJf96ZJCnkE9nphzWA+Ys3cGq+B6F+2vmOY7ohXlkcOTy3wtBNCX' +
  'I2bo74Qf4ZuUU5wl9Y6lvmIQmv5MxWqbzDaItP3f58KlaRicobN+dsslGWKW1oNvz0hAF88f6GPlyy9QSwMEFAAAAAgAAAAhXD+t' +
  '/vqvAAAALAEAAAsAAABfcmVscy8ucmVsc43POw7CMAwA0J1TRN5pWgaEUEMXhNQVlQNEiZtWNB/F4dPbk4EBKgZG/57tunnaid0x' +
  '0uidgKoogaFTXo/OCLh0p/UOGCXptJy8QwEzEjSHVX3GSaY8Q8MYiGXEkYAhpbDnnNSAVlLhA7pc6X20MuUwGh6kukqDfFOWWx4/' +
  'DVigrNUCYqsrYN0c8B/c9/2o8OjVzaJLP3YsOrIso8Ek4OGj5vqdLjILPJ/Dv548vABQSwMEFAAAAAgAAAAhXCSuXw8/AgAAtQgA' +
  'ABEAAAB3b3JkL2RvY3VtZW50LnhtbN1WX2/TMBD/Kqe8k7TZ6LJqbYUm8cQDEiAekZu4bbQkjmy3obwBG4N9iYk/UrdqqKv2gPZN' +
  '7G/DOSa02jqBhlZNVKp9dz5ffve7c+Kdzus0gRHlImZZy6m7NQdoFrIozvot58Xzxw8CB4QkWUQSltGWM6bC6bR3imbEwmFKMwkY' +
  'IBPNouUMpMybnifCAU2JcFlOM1zrMZ4SiSrvewXjUc5ZSIXA+Gni+bVaw0tJnDkmZJdFYzPn5fCUm0nkJERfwFWKoRCBHyDGokl6' +
  'kvKW06g5Xrk3jmIUvN8b7WDlrnXZFeUcsoRxjDAiCWYcPNze2rIxxJvKutGoLLviqo3LxD7oV3DZ1h/VXL9Tp6AP1FxN1Jm6REVN' +
  '9L6aoeHCOEu7xSL8c5Kb13O889SWU3qCJWIZcDqKaXEL/Lco0gKiv3kdYmVbwf4BUj4zhE+R+bk+Uif4N8XQH8zwHu0nZvkr1mlq' +
  'fO+yHn+TxTL6R4UkESRxlxM+BkHSPKFr5ztYgTS4ke/PruntklbQb1GYW/Kn6two+lBNLPmLE+CuifIbE1lOoO7CSx5LChErMsC3' +
  'GsQRJTBmQ+z3lKZdyqHHWQpyQCEpD8K68Psr8PtX8b/6x989b68vrnmPTmz3XKhvZrbKuT7CPsNTPAP1A9vquz4Edan39Sezwwjm' +
  'tB/fp17zsdcGRELBhklUtlgS71GQDIjYMzoHSQl+MXnnv28xQUNpH5D3nxlAeGeo17drDZPEAOVGsFERWPl61a3AW9w42j8BUEsB' +
  'AhQAFAAAAAgAAAAhXBeYANfrAAAAsgEAABMAAAAAAAAAAAAAAIABAAAAAFtDb250ZW50X1R5cGVzXS54bWxQSwECFAAUAAAACAAA' +
  'ACFcP63++q8AAAAsAQAACwAAAAAAAAAAAAAAgAEcAQAAX3JlbHMvLnJlbHNQSwECFAAUAAAACAAAACFcJK5fDz8CAAC1CAAAEQAA' +
  'AAAAAAAAAAAAgAH0AQAAd29yZC9kb2N1bWVudC54bWxQSwUGAAAAAAMAAwC5AAAAYgQAAAAA'

export function sampleWorksheet(t: T) {
  const name = t('ورقة مراجعة الدرس', 'Lesson review') + '.docx'
  const data = 'data:' + formatForName(name)!.mime + ';base64,' + sample
  return { data, fields: fileDetails(data, uid('book'), name) }
}
