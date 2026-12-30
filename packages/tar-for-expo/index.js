// Every tar 7 release has open security advisories, and Expo CLI 54 calls tar 7:
// extract(options, files) without a file returns a stream to pipe the archive into.
// tar 8 takes the archive as `input` and returns a promise. Remove this package and
// its override in package.json once the project uses an Expo CLI built for tar 8.
const { PassThrough, Writable } = require('node:stream')
const tar = require('tar-modern')

function extract({ filter, ...options }, files = []) {
  if (filter) options.filter = filter
  if (options.file) return tar.extract(options, files)
  const input = new PassThrough()
  const done = tar.extract({ ...options, input }, files)
  // The error reaches the caller through final() or the next write.
  let failure
  done.catch(error => { failure = error; input.destroy() })
  return new Writable({
    write(chunk, encoding, callback) {
      if (failure) callback(failure)
      else if (input.write(chunk, encoding)) callback()
      else {
        const next = () => { input.off('drain', next); input.off('close', next); callback(failure) }
        input.once('drain', next)
        input.once('close', next)
      }
    },
    final(callback) { input.end(); done.then(() => callback(), callback) },
    destroy(error, callback) { input.destroy(error ?? undefined); callback(error) },
  })
}
module.exports = { ...tar, extract, x: extract }
