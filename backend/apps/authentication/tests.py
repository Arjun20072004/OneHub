from urllib.parse import parse_qs, urlparse

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    FRONTEND_URL="http://localhost:5173",
)
class PasswordResetTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = get_user_model().objects.create_user(
            username="customer@example.com",
            email="customer@example.com",
            password="OriginalPassword456!",
        )

    def test_password_reset_link_resets_password(self):
        response = self.client.post(
            reverse("password-reset"),
            {"email": self.user.email},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(mail.outbox), 1)
        reset_url = next(
            line for line in mail.outbox[0].body.splitlines()
            if line.startswith("http://")
        )
        query = parse_qs(urlparse(reset_url).query)
        response = self.client.post(
            reverse("password-reset-confirm"),
            {
                "uidb64": query["uidb64"][0],
                "token": query["token"][0],
                "new_password": "NewStrongPassword789!",
                "new_password_confirm": "NewStrongPassword789!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewStrongPassword789!"))

    def test_reset_request_does_not_disclose_unknown_email(self):
        response = self.client.post(
            reverse("password-reset"),
            {"email": "unknown@example.com"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(mail.outbox), 0)

    def test_invalid_reset_token_is_rejected(self):
        response = self.client.post(
            reverse("password-reset-confirm"),
            {
                "uidb64": "MQ",
                "token": "invalid",
                "new_password": "NewStrongPassword789!",
                "new_password_confirm": "NewStrongPassword789!",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)


class AdminRoleBootstrapTests(TestCase):
    def test_seed_and_grant_admin_role_commands_work(self):
        user = get_user_model().objects.create_user(
            username="admin@example.com",
            email="admin@example.com",
            password="StrongPassword456!",
        )

        call_command("seed_roles")
        call_command("grant_admin_role", user.email)

        user.refresh_from_db()
        self.assertTrue(user.is_staff)
        self.assertTrue(
            user.user_roles.filter(
                role__name="admin",
                role__is_active=True,
            ).exists()
        )

    def test_inactive_admin_role_does_not_authorize_admin_api(self):
        user = get_user_model().objects.create_user(
            username="inactive-admin@example.com",
            email="inactive-admin@example.com",
            password="StrongPassword456!",
        )
        from apps.users.models import Role, UserRole

        role = Role.objects.create(name=Role.RoleType.ADMIN, is_active=False)
        UserRole.objects.create(user=user, role=role)
        client = APIClient()
        client.force_authenticate(user)

        response = client.get(reverse("admin-users"))

        self.assertEqual(response.status_code, 403)
