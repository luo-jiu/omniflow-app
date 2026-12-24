import { createContext } from 'react';

// Private to the renderer. Neither the blob URL nor its key belongs in ThemeView.
export const WallpaperContext = createContext({ url: '', failed: false, custom: false });
