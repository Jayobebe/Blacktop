/** In every browser Blacktop runs in (iOS 14.5 and up); the project's library setting is a year older. */
declare class WeakRef<T extends object> {
  constructor(target: T);
  deref(): T | undefined;
}
