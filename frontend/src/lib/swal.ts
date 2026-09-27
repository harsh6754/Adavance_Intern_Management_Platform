import Swal, { type SweetAlertIcon } from 'sweetalert2';

const confirmButtonColor = '#2563eb';

export function showMessage(message: string, icon: SweetAlertIcon = 'error'): void {
  const title = icon === 'success' ? 'Success' : icon === 'warning' ? 'Notice' : 'Something went wrong';
  void Swal.fire({
    title,
    text: message,
    icon,
    confirmButtonText: 'OK',
    confirmButtonColor,
  });
}

export async function confirmAction(
  message: string,
  options: { title?: string; confirmText?: string } = {}
): Promise<boolean> {
  const result = await Swal.fire({
    title: options.title || 'Are you sure?',
    text: message,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonText: options.confirmText || 'Continue',
    cancelButtonText: 'Cancel',
    confirmButtonColor: '#b42318',
    reverseButtons: true,
    focusCancel: true,
  });
  return result.isConfirmed;
}
