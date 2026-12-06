import re

from django.db.models import Case, IntegerField, Q, Value, When


_STOP_WORDS = {
    "a",
    "an",
    "and",
    "available",
    "can",
    "find",
    "for",
    "get",
    "help",
    "i",
    "looking",
    "me",
    "need",
    "near",
    "on",
    "please",
    "same",
    "show",
    "similar",
    "the",
    "to",
    "want",
    "with",
}


def build_search(search, fields):
    terms = [
        term
        for term in re.findall(r"[a-z0-9]+", search.lower())
        if len(term) > 1 and term not in _STOP_WORDS
    ]
    matching = Q()
    ranking = Value(0, output_field=IntegerField())

    for term in terms:
        for field, weight in fields:
            condition = {f"{field}__icontains": term}
            matching |= Q(**condition)
            ranking += Case(
                When(**condition, then=Value(weight)),
                default=Value(0),
                output_field=IntegerField(),
            )

    if terms and fields:
        ranking += Case(
            When(
                **{f"{fields[0][0]}__icontains": " ".join(terms)},
                then=Value(100),
            ),
            default=Value(0),
            output_field=IntegerField(),
        )

    return terms, matching, ranking
