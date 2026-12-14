"""Conservative known-literal fast rejection; original regex handles every hit.

No private inputs, I/O, imports of target code, or change to the original reader.
All variants/encodings are taken from the original scanner's own lowercased
literal map. bytes.lower and bytes-regex IGNORECASE both fold ASCII only.
"""
def scanner_type(reader, delta):
    original = delta.scanner_type(reader)
    class NoHitPrefilterKnownOnly(original):
        def __init__(self, groups):
            super().__init__(groups)
            self._prefilter_literals = tuple({
                value for values in self.matches_by_value.values() for value in values
            })
        def _piece(self, name, base, chunk, origin):
            values = self._prefilter_literals
            # Preserve the original behavior even for an unsupported empty map
            # or zero-width literal. Valid gated inputs contain neither.
            if not values or any(not value for value in values):
                return super()._piece(name, base, chunk, origin)
            folded = chunk.lower()
            if not any(folded.find(value) >= 0 for value in values):
                return
            return super()._piece(name, base, chunk, origin)
    return NoHitPrefilterKnownOnly
