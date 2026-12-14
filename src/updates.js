function createUpdates(updater, version, publish) {
  let info = { status: 'idle', label: 'v' + version + ' · Проверить обновления', busy: !updater }
  function set(status, label, busy = false, detail = '') {
    info = { status, label, busy, detail }
    publish(info)
  }

  function fail(error) {
    set('error', 'Ошибка обновления · Повторить', false, error.message)
  }

  if (updater) {
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    updater.on('error', fail)
    updater.on('update-available', release => set('available', 'Скачать v' + release.version))
    updater.on('update-not-available', () => set('current', 'v' + version + ' · Обновлений нет'))
    updater.on('download-progress', progress => set('downloading', 'Загрузка ' + Math.round(progress.percent) + '%', true))
    updater.on('update-downloaded', () => set('ready', 'Установить и перезапустить'))
  }

  async function run(status) {
    if (!updater || info.busy || status !== info.status) return
    try {
      if (status === 'ready') {
        set('installing', 'Установка…', true)
        updater.quitAndInstall(true, true)
      } else if (status === 'available') {
        set('downloading', 'Загрузка…', true)
        await updater.downloadUpdate()
      } else {
        set('checking', 'Проверка обновлений…', true)
        await updater.checkForUpdates()
      }
    } catch (error) {
      fail(error)
    }
  }

  return { run, get info() { return info } }
}

module.exports = { createUpdates }
