import Swal from "sweetalert2";

export function success(titleText: string) {
  void Swal.fire({
    toast: true,
    position: "top-end",
    icon: "success",
    iconColor: "var(--success-accent)",
    titleText,
    showConfirmButton: false,
    showCloseButton: true,
    timer: 3000,
    timerProgressBar: true,
  });
}

export async function confirmArchive(name: string) {
  const result = await Swal.fire({
    icon: "warning",
    iconColor: "var(--warning-accent)",
    titleText: "Archive supplier?",
    text: name,
    showCancelButton: true,
    confirmButtonText: "Archive",
    confirmButtonColor: "var(--danger-500)",
    focusCancel: true,
  });
  return result.isConfirmed;
}
