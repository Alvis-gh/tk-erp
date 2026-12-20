import DeleteConfirmation from "./DeleteConfirmation"

const DeleteAccount = () => {
  return (
    <div className="max-w-md mt-4 rounded-lg border border-destructive/50 p-4">
      <h3 className="font-semibold text-destructive">注销账号</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        注销后无法恢复，请先处理名下的店铺。
      </p>
      <DeleteConfirmation />
    </div>
  )
}

export default DeleteAccount
