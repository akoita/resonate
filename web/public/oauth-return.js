// Google sign-in return page (#2876). The sign-in window lands here with the
// provider's one-time session id; the Resonate tab that opened it finishes
// sign-in. Tell that tab on a same-site channel, then close this window.
(function () {
  try {
    var channel = new BroadcastChannel("resonate-google-sign-in");
    channel.postMessage({ href: window.location.href });
    channel.close();
  } catch {
    // The opening tab also reads this window's address.
  }
  setTimeout(function () {
    window.close();
  }, 600);
})();
