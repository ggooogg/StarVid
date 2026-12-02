import Hls from 'hls.js'

export function filterAdsFromM3U8(content) {
  if (!content) return ''
  return content
    .split('\n')
    .filter((line) => !line.includes('#EXT-X-DISCONTINUITY'))
    .join('\n')
}

export class CustomHlsJsLoader extends Hls.DefaultConfig.loader {
  constructor(config) {
    super(config)
    const load = this.load.bind(this)
    this.load = function (context, cfg, callbacks) {
      if (context.type === 'manifest' || context.type === 'level') {
        const onSuccess = callbacks.onSuccess
        callbacks.onSuccess = function (response, stats, ctx) {
          if (response.data && typeof response.data === 'string') {
            response.data = filterAdsFromM3U8(response.data)
          }
          return onSuccess(response, stats, ctx, null)
        }
      }
      load(context, cfg, callbacks)
    }
  }
}
