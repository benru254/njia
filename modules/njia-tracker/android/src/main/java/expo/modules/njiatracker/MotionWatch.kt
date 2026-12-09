package expo.modules.njiatracker

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity

/**
 * "Restart when you move."
 *
 * Asks Android's motion detection (Google Play services) to tell us when you start
 * walking, running, cycling or riding in a vehicle. Android delivers that message
 * even when the recorder has been killed. RestartReceiver then starts the recorder
 * again if it is not running.
 *
 * Android forgets this request when the phone restarts, so it is made again on
 * every recorder start, after a phone restart, and by the watchdog.
 */
object MotionWatch {
  const val ACTION_MOTION = "expo.modules.njiatracker.MOTION"

  private val WATCHED = listOf(
    DetectedActivity.IN_VEHICLE,
    DetectedActivity.ON_BICYCLE,
    DetectedActivity.WALKING,
    DetectedActivity.RUNNING
  )

  fun hasPermission(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true // granted at install on Android 9 and older
    return ContextCompat.checkSelfPermission(context, Manifest.permission.ACTIVITY_RECOGNITION) ==
      PackageManager.PERMISSION_GRANTED
  }

  private fun pendingIntent(context: Context): PendingIntent {
    val i = Intent(context, RestartReceiver::class.java).setAction(ACTION_MOTION)
    // Google Play services adds the motion details to this intent, so it must be mutable.
    val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    return PendingIntent.getBroadcast(context, 2, i, PendingIntent.FLAG_UPDATE_CURRENT or mutable)
  }

  @SuppressLint("MissingPermission")
  fun register(context: Context) {
    val ctx = context.applicationContext
    if (!hasPermission(ctx)) {
      PointStore.get(ctx).event("info", "restart-when-moving is off: Physical activity permission not allowed")
      return
    }
    val transitions = WATCHED.map {
      ActivityTransition.Builder()
        .setActivityType(it)
        .setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER)
        .build()
    }
    try {
      ActivityRecognition.getClient(ctx)
        .requestActivityTransitionUpdates(ActivityTransitionRequest(transitions), pendingIntent(ctx))
        .addOnFailureListener { e ->
          PointStore.get(ctx).event("error", "motion detection not available: ${e.message}")
        }
    } catch (e: Exception) {
      PointStore.get(ctx).event("error", "motion detection not available: ${e.message}")
    }
  }

  @SuppressLint("MissingPermission")
  fun unregister(context: Context) {
    val ctx = context.applicationContext
    if (!hasPermission(ctx)) return
    try {
      ActivityRecognition.getClient(ctx).removeActivityTransitionUpdates(pendingIntent(ctx))
    } catch (e: Exception) {
      // nothing registered
    }
  }

  /** "in a vehicle" etc. if this intent is a motion message, else null. */
  fun describe(intent: Intent): String? {
    if (!ActivityTransitionResult.hasResult(intent)) return null
    val result = ActivityTransitionResult.extractResult(intent) ?: return null
    val last = result.transitionEvents.lastOrNull() ?: return null
    return when (last.activityType) {
      DetectedActivity.IN_VEHICLE -> "in a vehicle"
      DetectedActivity.ON_BICYCLE -> "on a bicycle"
      DetectedActivity.WALKING -> "walking"
      DetectedActivity.RUNNING -> "running"
      else -> "moving"
    }
  }
}
