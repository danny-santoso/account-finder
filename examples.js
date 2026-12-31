// Starting examples for the model, written by hand. "brandname" stands for any company.
// Adding a line here teaches every user's copy; corrections made in the app stay with that user.
const lines = s => s.trim().split("\n").map(x => x.trim());
export const EXAMPLES = {
  registered: lines(`Welcome to brandname
    Welcome! Let's get started
    You're all set
    Your brandname account is ready
    Your account is ready to use
    Getting started with brandname
    Get started with your new account
    You're in! Welcome to brandname
    Hi, welcome on board
    Thanks for joining brandname
    Thanks for creating an account
    Account created
    Registration confirmed
    You have successfully registered
    You're now a brandname member
    Your membership has started
    Your free trial has started
    We're glad you're here
    Great to have you with us
    Your brandname login details
    Your new brandname ID
    Nice to meet you, first steps in brandname
    Selamat datang di brandname
    Hai, selamat bergabung di brandname
    Akun brandname kamu sudah siap
    Akun Anda siap digunakan
    Pendaftaran berhasil
    Terima kasih sudah daftar
    Kamu resmi jadi member brandname`),
  verify: lines(`Verify your email address
    Please confirm your email
    Confirm your account
    Activate your account
    One more step to finish signing up
    Just one click to complete your registration
    Finish setting up your brandname account
    Almost there! Confirm it's you
    Please verify your brandname account
    Is this your email address?
    Validate your email to continue
    Email verification
    Click to activate
    Verifikasi email kamu
    Konfirmasi alamat email Anda
    Aktifkan akun kamu sekarang
    Tinggal satu langkah lagi untuk mendaftar
    Selesaikan pendaftaran kamu`),
  signin: lines(`New sign-in to your account
    New login to brandname from Chrome on Mac
    Your login code is 0
    0 is your brandname code
    Your verification code
    Your one-time passcode
    Here's your magic link
    Sign in to brandname
    Your temporary brandname code
    We noticed a new device
    Did you just log in?
    Unusual activity on your account
    Was this you?
    Security alert for your account
    Two-step verification is on
    Your secure link to log in
    Kode OTP kamu
    Kode verifikasi brandname
    Kode masuk kamu 0
    Login baru di akun kamu
    Aktivitas login terdeteksi
    Apakah ini kamu?`),
  reset: lines(`Reset your password
    Password reset request
    Forgot your password?
    Password reset instructions
    Instructions to reset your password
    Trouble signing in?
    Having trouble logging in to brandname?
    Get back into your account
    Set a new password
    Choose a new password for brandname
    Create a new password
    Recover your brandname account
    Request to change password
    Atur ulang kata sandi
    Lupa kata sandi
    Permintaan reset password
    Buat kata sandi baru
    Link untuk mengganti kata sandi`),
  changed: lines(`Your password was changed
    Your password has been updated
    Password changed successfully
    Password reset successful
    You changed your brandname password
    Your new password is set
    Your brandname password was just changed
    Confirmation of password change
    Kata sandi berhasil diubah
    Password kamu sudah diganti
    Perubahan kata sandi berhasil
    Kata sandi Anda telah diperbarui`),
  closing: lines(`We received your account deletion request
    Request to delete your account
    Confirm that you want to delete your account
    Your account is scheduled for deletion
    Your account will be deleted in 0 days
    Your account will be closed soon
    Your data will be deleted in 0 days
    We're about to delete your inactive account
    Last chance to keep your account
    Log in to keep your account
    Your brandname account has been deactivated
    You asked us to close your account
    You asked us to delete your data
    Account closure in progress
    Permintaan hapus akun diterima
    Akun kamu akan dihapus dalam 0 hari
    Konfirmasi penghapusan akun
    Akun Anda dinonaktifkan
    Permintaan penutupan akun`),
  deleted: lines(`Your account has been deleted
    Account deleted
    Your brandname account is now closed
    Your account has been closed
    We've deleted your account
    Account deletion complete
    Your brandname account is gone
    Goodbye from brandname
    Goodbye, we've removed your account
    Farewell from brandname
    Your profile and data have been erased
    Your data has been deleted
    Your personal data has been removed
    All your data was permanently deleted
    Account closure confirmed
    You've left brandname
    Your account no longer exists
    We've closed your account as requested
    We're sorry to see you leave, your account is deleted
    Akun kamu sudah dihapus
    Akun Anda telah ditutup
    Penghapusan akun selesai
    Data kamu sudah dihapus
    Sampai jumpa, akun kamu telah dihapus`),
  other: lines(`Weekly deals just for you
    Your order has shipped
    Your order is confirmed
    Order confirmation 0
    Your receipt from brandname
    Invoice 0 from brandname
    Payment received
    Payment confirmation
    Your payment was successful
    Your statement is ready
    Your account statement for June
    Your monthly summary
    Your weekly report
    0% off this weekend only
    New arrivals this week
    Flash sale ends tonight
    Last chance to save 0%
    Don't miss out on these offers
    Last chance to register for the webinar
    Welcome to the team
    Welcome to our newsletter
    Welcome to issue 0
    Welcome to summer
    You're subscribed to our newsletter
    Please confirm your subscription
    You have been unsubscribed
    You've unsubscribed from marketing emails
    Sorry to see you go, you are unsubscribed
    Your subscription will renew soon
    Your subscription has been cancelled
    Your booking is confirmed
    Confirm your booking
    Confirm your appointment
    Your appointment is confirmed
    Your reservation at 0
    Your ticket has been closed
    Your support request was received
    Your request has been closed
    Your refund has been processed
    Your package was delivered
    Delivery update for your order
    Your listing has been removed
    Your listing was deleted
    Your post was removed
    Your comment was deleted
    Your photo has been deleted
    Your file has been deleted
    Your backup was deleted
    Your project has been deleted
    A card was removed from your account
    Someone sent you a message
    You have a new message
    You have 0 new notifications
    Your friend request
    New followers this week
    Someone commented on your post
    Someone mentioned you
    Invitation to a meeting
    Event reminder tomorrow
    You're registered for the webinar
    Your registration for the conference
    Thanks for registering for our event
    Thanks for your order
    Thanks for your purchase
    Thank you for your feedback
    How was your order?
    Rate your experience
    Take our survey
    Updates to our terms of service
    We've updated our privacy policy
    Changes to our privacy policy
    Important changes to your account terms
    Service maintenance notice
    New features in brandname
    What's new this month
    Product update
    Release notes 0
    Your plan is about to expire
    Your credit card is expiring
    Your points will expire soon
    You earned 0 points
    Your balance is low
    Transfer successful
    Top up successful
    Transaction notification
    Job alert: new jobs for you
    New jobs matching your profile
    Your application was received
    Recommended for you
    Items in your cart are waiting
    You left something behind
    How to keep your account safe
    Tips to choose a strong password
    How to delete your account
    Your build has failed
    Build succeeded
    Pull request merged
    Promo spesial untuk kamu
    Diskon 0% hari ini
    Pesanan kamu sudah dikirim
    Pesanan kamu telah selesai
    Pesanan dibatalkan
    Pembayaran berhasil
    Pembayaran kamu telah diterima
    Bukti pembayaran
    Tagihan bulan ini
    Transfer berhasil
    Top up berhasil
    Transaksi berhasil
    Gratis ongkir khusus kamu
    Jangan sampai ketinggalan promo
    Poin kamu akan hangus
    Beri ulasan untuk pesanan kamu
    Paket kamu sudah sampai
    Perubahan syarat dan ketentuan
    Pembaruan kebijakan privasi
    Undangan acara
    Iklan kamu telah dihapus
    Langganan kamu telah dibatalkan
    Kamu berhenti berlangganan newsletter`),
};
