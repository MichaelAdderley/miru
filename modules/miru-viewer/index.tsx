import { requireNativeView } from 'expo';
import type { ViewProps } from 'react-native';

export type CameraView = 'front' | 'side' | 'back';

type Props = ViewProps & {
  /** A USDZ file on this phone. The viewer never goes online. */
  avatarAsset: string;
  /** One USDZ file for each size. All of them are opened up front, so switching is instant. */
  shirtAsset: Record<string, string>;
  pantsAsset: Record<string, string>;
  selectedSize: { shirt: string; pants: string };
  /** Turns the person to a view. Use a new `id`, above 0, each time, so the same view can be asked for twice. */
  cameraCommand?: { view: CameraView; id: number };
  /** The empty scene is on screen. */
  onReady?: () => void;
  /** Everything is on screen, in these sizes. Also called after a size switch. */
  onLoaded?: (event: { nativeEvent: { sizes: { shirt?: string; pants?: string } } }) => void;
  /** This part couldn't be shown. What was on screen stays. */
  onError?: (event: { nativeEvent: { part: 'avatar' | 'shirt' | 'pants'; size: string | null } }) => void;
};

/** A person wearing a shirt and pants, drawn by RealityKit. Drag to turn, pinch to zoom, and move two fingers to look higher or lower. */
export const MiruViewer = requireNativeView<Props>('MiruViewer');
