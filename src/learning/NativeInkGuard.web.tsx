import React, { type PropsWithChildren } from 'react';
import { View } from 'react-native';

export function NativeInkGuard({ children }: PropsWithChildren) {
  return <View style={{ width: '100%' }}>{children}</View>;
}
