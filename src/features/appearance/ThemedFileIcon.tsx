import { useContext, type ImgHTMLAttributes } from 'react';
import { AppearanceViewContext } from './appearance.context';
import { getMinimalNodeIconUrl } from './node-icon-assets';

export default function ThemedFileIcon({ assetName, src, ...imageProps }: ImgHTMLAttributes<HTMLImageElement> & { assetName: string }) {
  const view = useContext(AppearanceViewContext);
  return <img {...imageProps} src={getMinimalNodeIconUrl(view, assetName) ?? src} />;
}
