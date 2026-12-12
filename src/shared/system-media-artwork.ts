// On macOS an empty artwork array can leave the last player's cover in Now Playing
// when Chromium switches documents. A transparent 256px PNG replaces it explicitly
// (tiny images are ignored). Keep this out of the registry and library metadata.
export const EMPTY_SYSTEM_ARTWORK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEAAQAAAAB0CZXLAAAAAnRSTlMAAHaTzTgAAAAfSURBVHic7cEBDQAAAMKg909tDjegAAAAAAAAAAC+DSEAAAHxZyHuAAAAAElFTkSuQmCC';
