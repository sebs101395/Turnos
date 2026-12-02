// Puente entre la app web y las funciones nativas de Android (Capacitor).
// Se empaqueta con esbuild en www/native.js y solo se incluye en el APK.
// app.js lo usa a través de window.Native; en la versión web no existe.
import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Preferences } from '@capacitor/preferences';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Browser } from '@capacitor/browser';

const CHANNEL = 'turnos';
// Plugin propio (android/.../WidgetPlugin.java): redibuja el widget "Próximo turno"
const TurnosWidget = registerPlugin('TurnosWidget');

window.Native = {
  isNative: Capacitor.isNativePlatform(),

  // ---- Almacenamiento nativo (SharedPreferences, incluido en la copia automática de Android) ----
  async getStore(key) {
    const { value } = await Preferences.get({ key });
    return value;
  },
  async setStore(key, value) {
    await Preferences.set({ key, value });
    TurnosWidget.refresh().catch(() => {}); // el widget lee estos mismos datos
  },

  // ---- Archivos: se escriben en caché y se abren con el menú "Compartir" de Android ----
  async shareFile(name, mime, text) {
    const { uri } = await Filesystem.writeFile({
      path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8,
    });
    await Share.share({ title: name, files: [uri], dialogTitle: 'Guardar o compartir' });
  },

  // ---- Barras del sistema: íconos claros sobre la barra superior de color;
  //      la barra de navegación sigue el tema (claro u oscuro) ----
  setBars(darkTheme) {
    SystemBars.setStyle({ bar: SystemBarType.StatusBar, style: SystemBarsStyle.Dark }).catch(() => {});
    SystemBars.setStyle({ bar: SystemBarType.NavigationBar, style: darkTheme ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  },

  // ---- Inicio de sesión con Google: se abre en el navegador y vuelve a la app por co.misturnos.app://login ----
  authRedirect: 'co.misturnos.app://login',
  async openAuth(url) {
    await Browser.open({ url, windowName: '_self' });
  },
  onAuthRedirect(handler) {
    App.addListener('appUrlOpen', ({ url }) => {
      if (!url?.startsWith('co.misturnos.app://login')) return;
      Browser.close().catch(() => {});
      handler(new URL(url.replace('co.misturnos.app://', 'https://app/')));
    });
  },

  // ---- Botón "atrás" de Android ----
  onBack(handler) {
    App.addListener('backButton', () => {
      if (!handler()) App.minimizeApp();
    });
  },
  onResume(handler) {
    App.addListener('resume', handler);
  },

  // ---- Recordatorios de turno ----
  async notifPermission(request = false) {
    let p = await LocalNotifications.checkPermissions();
    if (p.display !== 'granted' && request) p = await LocalNotifications.requestPermissions();
    return p.display === 'granted';
  },
  async exactAlarms() {
    try { return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted'; } catch { return true; }
  },
  async openExactAlarmSettings() {
    try { await LocalNotifications.changeExactNotificationSetting(); } catch {}
  },
  async testNotification() {
    if (!(await this.notifPermission(true))) throw new Error('sin permiso');
    await LocalNotifications.createChannel({ id: CHANNEL, name: 'Recordatorios de turno', importance: 4, visibility: 1 }).catch(() => {});
    await LocalNotifications.schedule({
      notifications: [{
        id: 9999, title: 'Mis Turnos', body: 'Así se verán los avisos antes de cada turno.', channelId: CHANNEL,
        smallIcon: 'ic_stat_turno', schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true },
      }],
    });
  },
  /** Reemplaza todos los recordatorios pendientes por la lista dada: [{id, at: Date, title, body}] */
  async replaceReminders(list) {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) {
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }
    if (!list.length) return { count: 0 };
    await LocalNotifications.createChannel({
      id: CHANNEL, name: 'Recordatorios de turno', description: 'Aviso antes de que empiece cada turno', importance: 4, visibility: 1,
    }).catch(() => {});
    const res = await LocalNotifications.schedule({
      notifications: list.map((n) => ({
        id: n.id, title: n.title, body: n.body, channelId: CHANNEL, smallIcon: 'ic_stat_turno',
        schedule: { at: n.at, allowWhileIdle: true },
      })),
    });
    return { count: res.notifications.length, inexact: !!res.warning };
  },
};
