// ==UserScript==
// @name         EOIR Auto-Login
// @namespace    eoir-gateway
// @version      3.1
// @description  EOIR portal auto-login (email + password + passkey). v3.1: OTP yerine 1Password passkey secilir, ngrok kaldirildi.
// @match        https://doj-login-ext.okta-gov.com/*
// @match        https://portal.eoir.justice.gov/*
// @grant        GM_xmlhttpRequest
// @grant        GM_cookie
// @connect      eoir-gateway.vercel.app
// @downloadURL  https://eoir-gateway.vercel.app/eoir-autofill.user.js
// @updateURL    https://eoir-gateway.vercel.app/eoir-autofill.user.js
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict'

  // ============================================================
  // CONFIG
  // ============================================================
  var GATEWAY_URL = 'https://eoir-gateway.vercel.app'

  console.log('EOIR Auto-Login v3.1: Gateway =', GATEWAY_URL)

  // --- EOIR portal: clear cookies only ---
  if (window.location.hostname !== 'doj-login-ext.okta-gov.com') {
    var cookies = document.cookie.split(';')
    for (var i = 0; i < cookies.length; i++) {
      var c = cookies[i].trim()
      var name = c.split('=')[0]
      if (name) {
        document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;'
        document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/; domain=' + window.location.hostname + ';'
      }
    }
    console.log('EOIR Auto-Login: EOIR portal cookies temizlendi')
    return
  }

  function humanDelay(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min
  }

  // ============================================================
  // CREDENTIALS FETCH (degismedi)
  // ============================================================
  function fetchCredentials(callback) {
    GM_xmlhttpRequest({
      method: 'GET',
      url: GATEWAY_URL + '/api/check-ip',
      onload: function (res) {
        try {
          var data = JSON.parse(res.responseText)
          console.log('EOIR Auto-Login: API yaniti -', data.allowed ? 'VPN aktif' : 'VPN aktif degil')
          callback(null, data)
        } catch (e) {
          callback('JSON parse hatasi')
        }
      },
      onerror: function (e) {
        callback('Baglanti hatasi')
      },
    })
  }

  // ============================================================
  // FORM HELPERS (degismedi)
  // ============================================================
  function fillInput(el, value) {
    el.focus()
    var descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value)
    } else {
      el.value = value
    }
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }))
  }

  function waitFor(selectors, timeout) {
    timeout = timeout || 30000
    return new Promise(function (resolve, reject) {
      function check() {
        for (var i = 0; i < selectors.length; i++) {
          var el = document.querySelector(selectors[i])
          if (el) return el
        }
        return null
      }
      var found = check()
      if (found) return resolve(found)

      var observer = new MutationObserver(function () {
        var el = check()
        if (el) { observer.disconnect(); resolve(el) }
      })
      observer.observe(document.documentElement, { childList: true, subtree: true })
      setTimeout(function () { observer.disconnect(); reject('Timeout') }, timeout)
    })
  }

  function clickSubmit() {
    var selectors = [
      'input[type="submit"]',
      'button[type="submit"]',
      '[data-type="save"]',
      'a[data-type="save"]',
      '.button-primary',
      '.o-form-button-bar input',
    ]
    for (var i = 0; i < selectors.length; i++) {
      var btn = document.querySelector(selectors[i])
      if (btn) {
        console.log('EOIR Auto-Login: Buton tiklandi -', selectors[i])
        btn.click()
        return true
      }
    }
    return false
  }

  // ============================================================
  // PASSKEY HANDLING
  // OTP yerine "Security Key or Biometric Authenticator" secilir.
  // Onayi kullanici 1Password penceresinden verir, script kod girmez.
  // ============================================================
  function findByText(selector, pattern) {
    var els = document.querySelectorAll(selector)
    for (var i = 0; i < els.length; i++) {
      var text = (els[i].textContent || '') + ' ' + (els[i].getAttribute('aria-label') || '')
      if (pattern.test(text)) return els[i]
    }
    return null
  }

  // Okta passkey'i istedi, 1Password penceresi acilmis olmali
  function isPasskeyChallenge() {
    return !!(document.querySelector('.oie-verify-webauthn') ||
      findByText('h1, h2, h3', /verify with security key or biometric/i))
  }

  // Yontem listesindeki passkey satirinin Select butonu
  function findPasskeyOption() {
    var btn = document.querySelector(
      '[data-se="webauthn"] a, [data-se="webauthn"] button, [data-se="webauthn"] [role="button"]'
    )
    if (btn) return btn
    var row = findByText('.authenticator-row, [data-se="authenticator-button"]', /security key or biometric/i)
    if (row) return row.querySelector('a, button, [role="button"]') || row
    return null
  }

  // Okta dogrudan Okta Verify ekranina giderse yontem listesine donmek icin
  function findSwitchLink() {
    return document.querySelector('[data-se="switchAuthenticator"], a.js-switchAuthenticator') ||
      findByText('a', /verify with something else/i)
  }

  function handlePasskey() {
    var deadline = Date.now() + 30000
    var switched = false

    function tick() {
      // Sifre ekrani hala aciksa bekle, oradaki linklere dokunma
      if (!document.querySelector('input[type="password"]')) {
        if (isPasskeyChallenge()) {
          console.log('EOIR Auto-Login: Passkey ekrani acik - 1Password penceresinden onayla.')
          return
        }

        var option = findPasskeyOption()
        if (option) {
          setTimeout(function () {
            option.click()
            console.log('EOIR Auto-Login: Passkey secildi - 1Password penceresinden onayla.')
          }, humanDelay(800, 1500))
          return
        }

        var switchLink = !switched && findSwitchLink()
        if (switchLink) {
          switched = true
          switchLink.click()
          console.log('EOIR Auto-Login: Okta Verify ekrani atlandi, yontem listesi aciliyor')
        }
      }

      if (Date.now() < deadline) {
        setTimeout(tick, 500)
      } else {
        console.log('EOIR Auto-Login: Passkey secenegi bulunamadi (timeout)')
      }
    }

    tick()
  }

  // ============================================================
  // MAIN FLOW
  // ============================================================
  fetchCredentials(function (err, result) {
    if (err) {
      console.log('EOIR Auto-Login: Hata -', err)
      return
    }
    if (!result || !result.allowed || !result.credentials) {
      console.log('EOIR Auto-Login: VPN aktif degil veya credentials yok.')
      return
    }

    var email = result.credentials.email
    var password = result.credentials.password

    var emailSelectors = [
      'input[name="identifier"]',
      'input[name="username"]',
      'input[type="email"]',
      'input[id*="identifier"]',
      'input[id*="username"]',
      'input[id*="okta-signin-username"]',
      'input[autocomplete="username"]',
    ]

    waitFor(emailSelectors, 30000).then(function (emailInput) {
      setTimeout(function () {
        fillInput(emailInput, email)
        setTimeout(function () {
          clickSubmit()

          var passSelectors = [
            'input[type="password"]',
            'input[name="credentials.passcode"]',
            'input[name="passcode"]',
            'input[id*="password"]',
            'input[id*="okta-signin-password"]',
            'input[autocomplete="current-password"]',
          ]

          waitFor(passSelectors, 30000).then(function (passInput) {
            setTimeout(function () {
              fillInput(passInput, password)
              setTimeout(function () {
                clickSubmit()
                handlePasskey()
              }, humanDelay(1000, 2500))
            }, humanDelay(1500, 3000))
          }).catch(function () {
            console.log('EOIR Auto-Login: Sifre alani bulunamadi (timeout)')
          })
        }, humanDelay(1000, 2500))
      }, humanDelay(1500, 3000))
    }).catch(function () {
      console.log('EOIR Auto-Login: Email alani yok, MFA sayfasi mi kontrol ediliyor...')
      handlePasskey()
    })
  })
})()
