export interface PackedDayEvent<T> {
  event: T;
  /** Minutes since midnight. */
  startMin: number;
  /** Minutes since midnight, capped at 24:00 if the event crosses midnight. */
  endMin: number;
  /** Horizontal slot of this event inside its overlap group (0-based). */
  lane: number;
  /** Number of slots in this event's overlap group. */
  lanes: number;
}

/** "yyyy-MM-dd HH:mm:ss" -> minutes since midnight. */
export function minutesOfDay(timestamp: string): number {
  const hours = Number(timestamp.slice(11, 13));
  const minutes = Number(timestamp.slice(14, 16));
  return hours * 60 + minutes;
}

/**
 * Lays out the events of ONE day so overlapping ones sit side by side
 * instead of on top of each other. Events are grouped into clusters of
 * transitively overlapping events; inside a cluster each event takes the
 * first free lane, and all events of the cluster share the same lane count.
 */
export function packDayEvents<T extends { start: string; end: string }>(
  events: T[],
): PackedDayEvent<T>[] {
  const items = events
    .map((event) => {
      const startMin = minutesOfDay(event.start);
      const sameDay = event.start.slice(0, 10) === event.end.slice(0, 10);
      const endMin = sameDay ? minutesOfDay(event.end) : 24 * 60;
      return { event, startMin, endMin: Math.max(endMin, startMin) };
    })
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  const result: PackedDayEvent<T>[] = [];
  let cluster: PackedDayEvent<T>[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;

  const closeCluster = () => {
    cluster.forEach((e) => (e.lanes = laneEnds.length));
    result.push(...cluster);
    cluster = [];
    laneEnds = [];
  };

  for (const item of items) {
    if (cluster.length > 0 && item.startMin >= clusterEnd) closeCluster();

    let lane = laneEnds.findIndex((end) => end <= item.startMin);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.endMin);
    } else {
      laneEnds[lane] = item.endMin;
    }
    clusterEnd = cluster.length === 0 ? item.endMin : Math.max(clusterEnd, item.endMin);
    cluster.push({ ...item, lane, lanes: 1 });
  }
  if (cluster.length > 0) closeCluster();

  return result;
}
