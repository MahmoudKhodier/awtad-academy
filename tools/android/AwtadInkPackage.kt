package org.awtad.ink

import android.view.MotionEvent
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.views.view.ReactViewGroup
import com.facebook.react.views.view.ReactViewManager

class AwtadInkPackage : ReactPackage {
  override fun createViewManagers(reactContext: ReactApplicationContext) =
    listOf<ReactViewManager>(InkHostManager())
}

private class InkHostManager : ReactViewManager() {
  override fun getName() = "AwtadInkHost"
  override fun createViewInstance(context: ThemedReactContext): ReactViewGroup = InkHost(context)
}

private class InkHost(context: ThemedReactContext) : ReactViewGroup(context) {
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    // A fast stroke can pass Android's scroll threshold before JS gets its first
    // frame. Reserve this pointer sequence immediately and keep delivering it
    // to the normal RN children. Gestures outside the canvas can still scroll.
    val action = event.actionMasked
    if (action == MotionEvent.ACTION_DOWN) parent?.requestDisallowInterceptTouchEvent(true)
    val handled = super.dispatchTouchEvent(event)
    if (!handled || action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
      parent?.requestDisallowInterceptTouchEvent(false)
    }
    return handled
  }
}
