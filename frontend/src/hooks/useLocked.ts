import useAuth from "./useAuth"
export function useLocked(module: string) {
  const { user } = useAuth()
  return (
    !user ||
    (!user.is_superuser &&
      !!(user.read_only || user.locked_modules?.includes(module)))
  )
}
