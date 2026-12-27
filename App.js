import { Component, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Button, Linking, SafeAreaView, StyleSheet, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { WebView } from 'react-native-webview';

const URL = 'https://sterling.company/wa/';
const KEY = 'waleads.creds';
const VERSION = '1.0.0'; // = app.json version
const EXT_SCHEMES = /^(tg|tel|mailto|whatsapp):/i;
const EXT_HOSTS = /^https?:\/\/(t\.me|wa\.me)(\/|$)/i;
const BRIDGE = `window.NINA_APP = ${JSON.stringify({ version: VERSION, push: true })}; true;`;

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }),
  });
} catch (_) {}

// Кнопки в уведомлении. Все открывают приложение: при закрытом приложении iOS не гарантирует фоновый JS.
try {
  const act = (identifier, buttonTitle, auth) => ({ identifier, buttonTitle, options: { opensAppToForeground: true, isAuthenticationRequired: auth } });
  const snooze = act('snooze', 'Отложить на 1 ч', true);
  const open = act('open', 'Открыть', false);
  Notifications.setNotificationCategoryAsync('wa_reply', [act('send', 'Отправить', true), snooze, open]).catch(() => {});
  Notifications.setNotificationCategoryAsync('wa_open', [snooze, open]).catch(() => {});
} catch (_) {}

const HANDLED = 'waleads.handled';
const seen = new Set();
const api = async (path, body) => {
  const c = JSON.parse((await SecureStore.getItemAsync(KEY)) || 'null');
  if (!c) throw new Error('нет входа');
  const r = await fetch(URL + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-WA': '1', Authorization: 'Basic ' + btoa(`${c.username}:${c.password}`) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const setBadge = (n) => { if (Number.isInteger(n) && n >= 0) Notifications.setBadgeCountAsync(n).catch(() => {}); };
// require в try: в сборке без виджета нативного модуля нет, приложение должно открываться и так
const updateWidget = (j) => {
  if (!Number.isInteger(j.badge)) return;
  try {
    const at = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    require('./QueueWidget').default.updateSnapshot({ waiting: j.badge, hot: j.hot, at });
  } catch (_) {}
};
const refreshBadge = () => api('api/badge').then((j) => { setBadge(j.badge); updateWidget(j); }).catch(() => {});

// path из push: wa/ или wa/?d=<черновик>
const pathToUrl = (p) => (typeof p === 'string' && /^wa\/(\?d=\d+)?$/.test(p) ? URL + p.slice(3) : null);
const deepUrl = (u) => (u && u.startsWith('waleads://') ? pathToUrl(u.slice(10).replace(/^\/+/, '')) : null);

function Main() {
  const [creds, setCreds] = useState(undefined); // undefined = грузим, null = нет
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const webRef = useRef(null);
  const prev = useRef(AppState.currentState);
  const [start, setStart] = useState(null); // deep-link холодного старта

  const goTo = (url) => {
    if (!url) return;
    if (webRef.current) webRef.current.injectJavaScript(`location.href = ${JSON.stringify(url)}; true;`);
    else setStart(url);
  };

  const pushData = (r) => r?.notification?.request?.content?.data ?? r?.notification?.request?.trigger?.payload?.body ?? {};
  const pushPath = (r) => pushData(r).path ?? r?.notification?.request?.trigger?.payload?.path;

  const onResponse = async (r) => {
    if (!r) return;
    const action = r.actionIdentifier;
    const url = pathToUrl(pushPath(r));
    if (action !== 'send' && action !== 'snooze') { goTo(url); return; }
    // одно нажатие выполняется один раз: слушатель + getLast, в том числе после перезапуска
    const key = `${r.notification.request.identifier}:${r.notification.date}:${action}`;
    if (seen.has(key)) return;
    seen.add(key);
    if ((await SecureStore.getItemAsync(HANDLED).catch(() => null)) === key) return;
    await SecureStore.setItemAsync(HANDLED, key).catch(() => {});
    Notifications.clearLastNotificationResponseAsync?.()?.catch?.(() => {});
    const { draft_id: id, v } = pushData(r);
    if (!id) { goTo(url); return; }
    try {
      const j = action === 'send'
        ? await api(`api/draft/${id}/push-send`, { v })
        : await api(`api/draft/${id}/snooze`, { preset: '1h' });
      if (j.ok) Alert.alert(action === 'send' ? (j.msg || 'Отправлено') : 'Отложено на 1 час');
      else Alert.alert(action === 'send' ? 'Не отправлено' : 'Не отложено', j.msg || j.error || `Ошибка ${j.status}`);
    } catch (_) {
      Alert.alert('Нет связи', 'Проверьте в карточке, выполнилось ли действие.');
    }
    goTo(url);
    refreshBadge();
  };

  useEffect(() => {
    let subs = [];
    try {
      Notifications.getLastNotificationResponseAsync().then(onResponse).catch(() => {});
      subs.push(Notifications.addNotificationResponseReceivedListener(onResponse));
    } catch (_) {}
    try {
      Linking.getInitialURL().then((u) => goTo(deepUrl(u))).catch(() => {});
      subs.push(Linking.addEventListener('url', (e) => goTo(deepUrl(e.url))));
    } catch (_) {}
    return () => subs.forEach((x) => { try { x.remove(); } catch (_) {} });
  }, []);

  useEffect(() => {
    refreshBadge();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') refreshBadge();
      if (st === 'active' && prev.current === 'background') webRef.current?.injectJavaScript('window.ninaResume && window.ninaResume(); true;');
      if (st === 'background') refreshBadge();      // свежие числа на виджет при уходе из приложения
      prev.current = st;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!creds) return;
    refreshBadge();
    (async () => {
      try {
        const { status } = await Notifications.requestPermissionsAsync();
        if (status !== 'granted') return;
        const { data: token } = await Notifications.getDevicePushTokenAsync();
        await fetch(URL + 'api/apns/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-WA': '1', Authorization: 'Basic ' + btoa(`${creds.username}:${creds.password}`) },
          body: JSON.stringify({ token, platform: 'ios' }),
        });
      } catch (_) {}
    })();
  }, [creds]);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((v) => setCreds(v ? JSON.parse(v) : null))
      .catch(() => setCreds(null));
  }, []);

  const logout = async (msg) => {
    await SecureStore.deleteItemAsync(KEY).catch(() => {});
    setError(msg || '');
    setCreds(null);
  };

  if (creds === undefined) {
    return <View style={s.center}><ActivityIndicator /></View>;
  }

  if (!creds) {
    return (
      <SafeAreaView style={s.center}>
        <StatusBar style="dark" />
        <Text style={s.title}>Лиды WA</Text>
        <TextInput style={s.input} value={user} onChangeText={setUser} autoCapitalize="none" autoCorrect={false} placeholder="Логин" />
        <TextInput style={s.input} value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" placeholder="Пароль" />
        {!!error && <Text style={s.error}>{error}</Text>}
        <Button
          title="Войти"
          onPress={async () => {
            const c = { username: user.trim(), password: pass };
            await SecureStore.setItemAsync(KEY, JSON.stringify(c));
            setError('');
            setCreds(c);
          }}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.flex}>
      <StatusBar style="dark" />
      <WebView
        ref={webRef}
        source={{ uri: start || URL }}
        injectedJavaScriptBeforeContentLoaded={BRIDGE}
        onShouldStartLoadWithRequest={(r) => {
          if (EXT_SCHEMES.test(r.url) || EXT_HOSTS.test(r.url) || !r.url.startsWith(URL)) {
            if (/^https?:|^about:/i.test(r.url) && !EXT_HOSTS.test(r.url) && !r.isTopFrame) return true; // iframe/подресурсы
            Linking.openURL(r.url).catch(() => {});
            return false;
          }
          return true;
        }}
        originWhitelist={['http://*', 'https://*', 'whatsapp-smb://*']}
        basicAuthCredential={creds}
        style={s.flex}
        pullToRefreshEnabled
        allowsBackForwardNavigationGestures
        onMessage={(e) => {
          try {
            const m = JSON.parse(e.nativeEvent.data);
            if (m.type === 'open_url') {
              Linking.canOpenURL(m.url)
                .then((ok) => Linking.openURL(ok ? m.url : m.fallback))
                .catch(() => webRef.current?.injectJavaScript("window.ninaNative && window.ninaNative({type:'open_url_failed'}); true;"));
              return;
            }
            if (m.type === 'badge') { setBadge(m.n); return; }
            if (m.type !== 'haptic') return;
            if (m.kind === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            else Haptics.impactAsync(m.kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
          } catch (_) {}
        }}
        onHttpError={(e) => { if (e.nativeEvent.statusCode === 401) logout('Неверный логин или пароль'); }}
        renderLoading={() => <ActivityIndicator style={s.center} />}
        startInLoadingState
      />
    </SafeAreaView>
  );
}

export default class App extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <View style={s.center}><Text style={s.title}>Лиды WA</Text><Button title="Перезапустить" onPress={() => this.setState({ failed: false })} /></View>;
    return <Main />;
  }
}

const s = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#FBF7F1' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FBF7F1', padding: 24 },
  title: { fontSize: 32, fontWeight: '600', marginBottom: 24 },
  input: { width: '100%', borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12, marginBottom: 12, fontSize: 16 },
  error: { color: '#c00', marginBottom: 12 },
});
