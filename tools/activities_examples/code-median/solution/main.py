def median(xs):
    """The middle value of the numbers xs; for an even count, the mean of the two middle ones."""
    if not xs:
        raise ValueError("median of an empty list")
    s = sorted(xs)
    m = len(s) // 2
    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2


if __name__ == "__main__":
    xs = [float(t) for t in input().split()]
    print(median(xs))
