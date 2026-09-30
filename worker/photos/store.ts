/**
 * The only file that knows where photo bytes live. Routes and the sweep use PhotoStore,
 * so moving to R2 later means a new implementation here plus the wrangler binding.
 */
export interface PhotoStore {
  put(key: string, bytes: ArrayBuffer): Promise<void>;
  get(key: string): Promise<ArrayBuffer | null>;
  delete(key: string): Promise<void>;
}

export function photoKey(householdId: string, photoId: string): string {
  return `photo/${householdId}/${photoId}`;
}

export function kvPhotoStore(kv: KVNamespace): PhotoStore {
  return {
    put: (key, bytes) => kv.put(key, bytes),
    get: (key) => kv.get(key, "arrayBuffer"),
    delete: (key) => kv.delete(key),
  };
}
