import React, { type PropsWithChildren } from 'react';
import { Platform, requireNativeComponent, UIManager, View, type ViewProps } from 'react-native';

// Expo Go and the other platforms use the normal React Native responder.
// Our Android build can reserve the canvas before the first JS frame.
const Host = Platform.OS === 'android' && UIManager.getViewManagerConfig?.('AwtadInkHost')
  ? requireNativeComponent<ViewProps>('AwtadInkHost')
  : View;

export function NativeInkGuard({ children }: PropsWithChildren) {
  return <Host collapsable={false} style={{ width: '100%' }}>{children}</Host>;
}
