import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';

/**
 * Pick a photo from the library (no permission prompt is needed for the system picker).
 * Camera capture with a just-in-time permission request comes with the native build in Stage 4.
 */
export function usePhotoPicker() {
  const [uri, setUri] = useState<string>();

  async function pick() {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (!result.canceled && result.assets[0]) setUri(result.assets[0].uri);
  }

  return { uri, pick, clear: () => setUri(undefined) };
}
