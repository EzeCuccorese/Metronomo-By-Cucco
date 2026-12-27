import { useEffect, useMemo } from 'react';
import { usePersistentState } from './usePersistentState';
import {
  DEFAULT_SKIN,
  SKIN_STORAGE_KEY,
  SKINS,
  applySkinToDocument,
  getSkinTheme,
  isSkinId,
  type SkinId,
} from '../theme/skins';

/** Persists and applies the active visual skin across MUI, CSS tokens, and document metadata. */
export function useSkin(room = false) {
  const [saved, setSkin] = usePersistentState<SkinId | null>(SKIN_STORAGE_KEY, null, isSkinId);
  const fallback = window.location.hash === '#editor' ? 'esmeralda' : DEFAULT_SKIN;
  const skin = room ? 'esmeralda' : saved ?? fallback;

  useEffect(() => {
    applySkinToDocument(skin);
  }, [skin]);

  const theme = useMemo(() => getSkinTheme(skin), [skin]);
  const definition = SKINS[skin];

  return useMemo(() => ({ skin, setSkin, definition, theme }), [skin, setSkin, definition, theme]);
}
