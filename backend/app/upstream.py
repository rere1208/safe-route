"""Accès aux services externes (Nominatim, OSRM, Overpass) : session HTTP
partagée avec timeouts et nouvelles tentatives, petit cache mémoire et
limitation de débit pour respecter les règles d'usage de Nominatim."""

import threading
import time
from collections import OrderedDict

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

USER_AGENT = "SafeRoute-EPSI-Demo/1.0"

# (connexion, lecture) en secondes : une requête bloquée ne doit jamais figer
# l'API indéfiniment.
DEFAULT_TIMEOUT = (5, 15)


class UpstreamError(Exception):
    """Un service externe est injoignable ou a répondu une erreur."""

    def __init__(self, service, message):
        super().__init__(f"{service} : {message}")
        self.service = service


def _make_session():
    session = requests.Session()
    retry = Retry(
        total=2,
        connect=2,
        # Pas de nouvel essai après un délai de lecture dépassé : le service
        # est lent, réessayer doublerait l'attente. Les appelants gèrent les
        # instances de secours et les budgets de temps.
        read=0,
        backoff_factor=0.6,
        status_forcelist=(429, 502, 503, 504),
        allowed_methods=frozenset({"GET", "POST"}),
        respect_retry_after_header=False,
        raise_on_status=False,
    )
    adapter = HTTPAdapter(max_retries=retry, pool_maxsize=10)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    session.headers["User-Agent"] = USER_AGENT
    return session


session = _make_session()


class TTLCache:
    """Cache clé → valeur avec durée de vie et taille maximale (LRU)."""

    def __init__(self, ttl_seconds, maxsize=256):
        self.ttl = ttl_seconds
        self.maxsize = maxsize
        self._data = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key):
        with self._lock:
            item = self._data.get(key)
            if item is None:
                return None
            expires_at, value = item
            if expires_at < time.monotonic():
                del self._data[key]
                return None
            self._data.move_to_end(key)
            return value

    def set(self, key, value):
        with self._lock:
            self._data[key] = (time.monotonic() + self.ttl, value)
            self._data.move_to_end(key)
            while len(self._data) > self.maxsize:
                self._data.popitem(last=False)

    def clear(self):
        with self._lock:
            self._data.clear()


class RateLimiter:
    """Garantit un intervalle minimal entre deux appels (thread-safe)."""

    def __init__(self, min_interval_s):
        self.min_interval = min_interval_s
        self._lock = threading.Lock()
        self._last = 0.0

    def wait(self):
        with self._lock:
            delay = self._last + self.min_interval - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            self._last = time.monotonic()


def request_json(service, method, url, *, timeout=DEFAULT_TIMEOUT, **kwargs):
    """Appelle un service externe et renvoie le JSON, ou lève UpstreamError."""
    try:
        response = session.request(method, url, timeout=timeout, **kwargs)
    except requests.RequestException as exc:
        raise UpstreamError(service, f"injoignable ({exc.__class__.__name__})") from exc

    if response.status_code >= 400:
        raise UpstreamError(service, f"réponse HTTP {response.status_code}")

    try:
        return response.json()
    except ValueError as exc:
        raise UpstreamError(service, "réponse illisible") from exc
