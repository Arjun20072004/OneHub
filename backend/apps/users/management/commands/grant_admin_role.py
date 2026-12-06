from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from apps.users.models import Role, UserRole


class Command(BaseCommand):
    help = "Grant a user the OneHub administrator role."

    def add_arguments(self, parser):
        parser.add_argument("email", help="Email of the existing administrator account.")

    def handle(self, *args, **options):
        email = options["email"].strip()
        user_model = get_user_model()
        user = user_model.objects.filter(email__iexact=email).first()
        if user is None:
            raise CommandError(f"No account exists for {email}.")
        if not user.is_active:
            raise CommandError("Cannot grant administrator access to an inactive account.")

        role = Role.objects.filter(name=Role.RoleType.ADMIN).first()
        if role is None:
            raise CommandError("Run `manage.py seed_roles` before granting the administrator role.")

        UserRole.objects.get_or_create(user=user, role=role)
        if not user.is_staff:
            user.is_staff = True
            user.save(update_fields=["is_staff"])
        self.stdout.write(self.style.SUCCESS(f"Administrator role granted to {user.email}."))
