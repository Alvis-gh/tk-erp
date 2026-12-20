import { useQuery } from "@tanstack/react-query"
import { InventoryService } from "@/client"

export const warehouseSelect =
  "h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm"

export function useWarehouses() {
  return useQuery({
    queryKey: ["warehouses"],
    queryFn: async () => (await InventoryService.warehouses()).data,
  })
}
