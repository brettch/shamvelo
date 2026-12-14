import { SlimActivity } from '../strava.js';
import { ActivityType } from '../strava/index.js';

export function isRealRide(activity: SlimActivity): boolean {
  return activity.type === ActivityType.Ride && activity.trainer !== true;
}

export function isVirtualRide(activity: SlimActivity): boolean {
  // The trainer flag reclassifies a ride as virtual; it doesn't make
  // non-ride activities (WeightTraining, Workout, ...) virtual.
  return activity.type === ActivityType.VirtualRide ||
    (activity.type === ActivityType.Ride && activity.trainer === true);
}

export function isAnyRide(activity: SlimActivity): boolean {
  return activity.type === ActivityType.Ride || activity.type === ActivityType.VirtualRide;
}
