import { WorkspaceItem } from '../types';

interface GooglePickerDoc {
  id: string;
  name: string;
  mimeType?: string;
  url?: string;
}

interface GooglePickerCallbackData {
  action: string;
  docs?: GooglePickerDoc[];
}

interface GooglePickerBuilderInstance {
  addView: (viewId: unknown) => GooglePickerBuilderInstance;
  setOAuthToken: (token: string) => GooglePickerBuilderInstance;
  setOrigin: (origin: string) => GooglePickerBuilderInstance;
  setCallback: (cb: (data: GooglePickerCallbackData) => void) => GooglePickerBuilderInstance;
  build: () => { setVisible: (visible: boolean) => void };
}

interface GoogleApiWindow {
  gapi?: {
    load: (
      module: string,
      options: { callback: () => void; onerror: () => void }
    ) => void;
  };
  google?: {
    picker?: {
      PickerBuilder: new () => GooglePickerBuilderInstance;
      ViewId: { DOCS: unknown };
      Action: { PICKED: string };
    };
  };
}

let pickerScriptPromise: Promise<void> | null = null;

function getGoogleWindow(): Window & GoogleApiWindow {
  return window as unknown as Window & GoogleApiWindow;
}

function loadGooglePickerApi(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  const win = getGoogleWindow();
  if (win.google?.picker) {
    return Promise.resolve();
  }
  if (pickerScriptPromise) {
    return pickerScriptPromise;
  }

  pickerScriptPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector(
      'script[src="https://apis.google.com/js/api.js"]'
    );
    const onApiLoaded = () => {
      const apiWin = getGoogleWindow();
      if (!apiWin.gapi) {
        reject(new Error('Google API istemcisi bulunamadı.'));
        return;
      }
      apiWin.gapi.load('picker', {
        callback: () => resolve(),
        onerror: () => reject(new Error('Google Picker kütüphanesi yüklenemedi.')),
      });
    };

    if (existingScript) {
      if (getGoogleWindow().gapi) {
        onApiLoaded();
      } else {
        existingScript.addEventListener('load', onApiLoaded, { once: true });
      }
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.onload = onApiLoaded;
    script.onerror = () => reject(new Error('Google API scripti yüklenemedi.'));
    document.head.appendChild(script);
  });

  return pickerScriptPromise;
}

export async function openGooglePicker(
  accessToken: string,
  onPicked: (item: WorkspaceItem) => void
): Promise<void> {
  await loadGooglePickerApi();
  const pickerNs = getGoogleWindow().google?.picker;
  if (!pickerNs) {
    throw new Error('Google Picker API yüklenemedi.');
  }

  const ancestorOrigins = window.location.ancestorOrigins;
  const pickerOrigin =
    ancestorOrigins && ancestorOrigins.length > 0
      ? ancestorOrigins[ancestorOrigins.length - 1]
      : window.location.origin;

  const picker = new pickerNs.PickerBuilder()
    .addView(pickerNs.ViewId.DOCS)
    .setOAuthToken(accessToken)
    .setOrigin(pickerOrigin)
    .setCallback((data: GooglePickerCallbackData) => {
      if (data.action === pickerNs.Action.PICKED && data.docs?.[0]) {
        const docItem = data.docs[0];
        onPicked({
          id: docItem.id,
          title: docItem.name,
          subtitle: docItem.mimeType,
          url: docItem.url,
        });
      }
    })
    .build();

  picker.setVisible(true);
}
