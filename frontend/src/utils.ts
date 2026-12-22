import { AxiosError } from "axios"

export function extractErrorMessage(err: Error): string {
  if (err instanceof AxiosError) {
    const errDetail = (err.response?.data as any)?.detail
    if (Array.isArray(errDetail) && errDetail.length > 0) {
      return "请检查输入内容和字段长度"
    }
    if (typeof errDetail === "string") {
      const messages: Record<string, string> = {
        "Invalid token": "重置链接无效",
        "New password cannot be the same as the current one":
          "新旧密码不能相同",
        "Incorrect email or password": "邮箱或密码不正确",
        "Inactive user": "账号已停用",
        "User with this email already exists": "此邮箱已注册",
        "Incorrect password": "当前密码不正确",
        "The user with this email already exists in the system": "此邮箱已注册",
      }
      return (
        messages[errDetail] ??
        (/[一-龥]/.test(errDetail)
          ? errDetail
          : "操作失败，请检查输入和账号权限")
      )
    }
    return "连接失败，请检查网络"
  }
  return "操作失败，请稍后再试"
}

export const handleError = function (this: (msg: string) => void, err: Error) {
  const errorMessage = extractErrorMessage(err)
  this(errorMessage)
}

export const getInitials = (name: string): string => {
  return name
    .split(" ")
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase()
}
