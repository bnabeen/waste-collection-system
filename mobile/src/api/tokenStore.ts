import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'safairoute.session';

/**
 * Session token storage. Native: expo-secure-store (Keychain / Keystore), never AsyncStorage.
 * Web build: kept in memory only, so a page reload signs the user out.
 */
let memoryToken: string | null = null;
const native = Platform.OS !== 'web';

export const tokenStore = {
  async get() {
    return native ? SecureStore.getItemAsync(KEY) : memoryToken;
  },
  async set(token: string) {
    if (native) await SecureStore.setItemAsync(KEY, token);
    else memoryToken = token;
  },
  async clear() {
    if (native) await SecureStore.deleteItemAsync(KEY);
    else memoryToken = null;
  },
};
