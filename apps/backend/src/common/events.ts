export type DomainEventName =
  | "appointment.created"
  | "appointment.updated"
  | "appointment.completed"
  | "order.created"
  | "order.paid"
  | "reminder.sent";

type Listener = (payload: unknown) => void | Promise<void>;

const listeners = new Map<DomainEventName, Set<Listener>>();

export const eventBus = {
  on(event: DomainEventName, fn: Listener): void {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(fn);
  },

  emit(event: DomainEventName, payload: unknown): void {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      void Promise.resolve(fn(payload)).catch(() => {
        /* swallow — subscriber logs */
      });
    }
  },
};
