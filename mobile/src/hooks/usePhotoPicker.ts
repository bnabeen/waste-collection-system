import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Platform } from 'react-native';

import type { PickedPhoto } from '@/api/reports';

const OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  // Re-encoded at 70% so a phone photo stays well under the server's 5 MB limit.
  quality: 0.7,
  exif: false,
};

/**
 * Take a photo with the camera or pick one from the library. The camera asks for permission
 * just in time; the library uses the system picker, which needs no permission.
 */
export function usePhotoPicker() {
  const [photo, setPhoto] = useState<PickedPhoto>();
  const [error, setError] = useState<string>();

  function keep(result: ImagePicker.ImagePickerResult) {
    const asset = !result.canceled ? result.assets[0] : undefined;
    if (asset) setPhoto({ uri: asset.uri, mimeType: asset.mimeType, fileName: asset.fileName, file: asset.file });
  }

  async function takePhoto() {
    setError(undefined);
    if (Platform.OS !== 'web') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError('Camera permission was not given. Choose a photo from your gallery instead.');
        return;
      }
    }
    try {
      keep(await ImagePicker.launchCameraAsync(OPTIONS));
    } catch {
      setError('The camera could not be opened. Choose a photo from your gallery instead.');
    }
  }

  async function chooseFromLibrary() {
    setError(undefined);
    keep(await ImagePicker.launchImageLibraryAsync(OPTIONS));
  }

  return {
    photo,
    error,
    takePhoto,
    chooseFromLibrary,
    clear: () => setPhoto(undefined),
    // Shorthands used by the collector screens (still on mock data).
    uri: photo?.uri,
    pick: chooseFromLibrary,
  };
}
